import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import Cookie, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_session_token
from app.db.models import Permission, Role, RolePermission, User, UserRole, UserSection, UserSession
from app.db.session import get_db


@dataclass(frozen=True)
class UserContext:
    """Resolved authenticated user with effective roles, permissions, and assigned sections."""

    user: User
    role_names: frozenset[str]
    permissions: frozenset[str]
    section_ids: frozenset[uuid.UUID]
    session_id: uuid.UUID

    def has_permission(self, permission_code: str) -> bool:
        return permission_code in self.permissions

    def has_any_permission(self, *permission_codes: str) -> bool:
        return any(code in self.permissions for code in permission_codes)

    def can_access_section(self, section_id: uuid.UUID) -> bool:
        if self.has_permission("documents.view_all"):
            return True
        return section_id in self.section_ids


def load_user_context(db: Session, user: User, session_id: uuid.UUID) -> UserContext:
    """Query roles, permissions, and section assignments for an active user."""
    role_rows = db.execute(
        select(Role.id, Role.name)
        .join(UserRole, UserRole.role_id == Role.id)
        .where(UserRole.user_id == user.id)
    ).all()
    role_ids = [row[0] for row in role_rows]
    role_names = frozenset(row[1] for row in role_rows)

    perm_codes: set[str] = set()
    if role_ids:
        perm_codes = set(
            db.scalars(
                select(Permission.code)
                .join(RolePermission, RolePermission.permission_id == Permission.id)
                .where(RolePermission.role_id.in_(role_ids))
            ).all()
        )

    section_ids = frozenset(
        db.scalars(select(UserSection.section_id).where(UserSection.user_id == user.id)).all()
    )

    return UserContext(
        user=user,
        role_names=role_names,
        permissions=frozenset(perm_codes),
        section_ids=section_ids,
        session_id=session_id,
    )


def get_current_user(
    request: Request,
    db: Session = Depends(get_db),
    session_cookie: str | None = Cookie(default=None, alias=get_settings().SESSION_COOKIE_NAME),
) -> UserContext:
    """Resolve and validate the HTTP-only session cookie against user_sessions."""
    if not session_cookie:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    token_digest = hash_session_token(session_cookie)
    now = datetime.now(timezone.utc)

    session_row = db.scalar(
        select(UserSession).where(
            UserSession.token_hash == token_digest,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
    )
    if not session_row:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session.",
        )

    user = db.scalar(select(User).where(User.id == session_row.user_id))
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account is inactive or unavailable.",
        )

    request.state.user_id = user.id
    return load_user_context(db, user, session_row.id)


def require_permission(*required_codes: str):
    """Dependency enforcing that the current user holds at least one required permission code."""

    def _checker(ctx: UserContext = Depends(get_current_user)) -> UserContext:
        if not ctx.has_any_permission(*required_codes):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: {' or '.join(required_codes)}",
            )
        return ctx

    return _checker
