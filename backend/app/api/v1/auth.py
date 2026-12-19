from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.auth import UserContext, get_current_user, load_user_context
from app.core.config import get_settings
from app.core.security import (
    generate_session_token,
    hash_password,
    session_expiry,
    validate_password_strength,
    verify_password,
)
from app.db.models import Section, User, UserSection, UserSession
from app.db.session import get_db
from app.schemas.auth import (
    AuthenticatedUserResponse,
    ChangePasswordRequest,
    LoginRequest,
    SectionBrief,
)
from app.services.audit import record_audit

router = APIRouter(prefix="/auth", tags=["Authentication"])


def _build_user_profile(db: Session, ctx: UserContext) -> AuthenticatedUserResponse:
    sections: list[SectionBrief] = []
    if ctx.section_ids:
        rows = db.scalars(
            select(Section).where(Section.id.in_(ctx.section_ids)).order_by(Section.name)
        ).all()
        sections = [SectionBrief(id=s.id, code=s.code, name=s.name) for s in rows]

    return AuthenticatedUserResponse(
        id=ctx.user.id,
        username=ctx.user.username,
        email=ctx.user.email,
        full_name=ctx.user.full_name,
        is_active=ctx.user.is_active,
        must_change_password=ctx.user.must_change_password,
        last_login_at=ctx.user.last_login_at,
        roles=sorted(ctx.role_names),
        permissions=sorted(ctx.permissions),
        sections=sections,
    )


@router.post("/login", response_model=AuthenticatedUserResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Authenticate a user and establish an HTTP-only session cookie."""
    user = db.scalar(select(User).where(User.username == payload.username.strip()))
    if not user or not verify_password(payload.password, user.password_hash):
        record_audit(
            db,
            action="LOGIN_FAILED",
            entity_type="user",
            details={"username": payload.username.strip()},
            ip_address=request.client.host if request.client else None,
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated. Contact your IT Administrator.",
        )

    settings = get_settings()
    raw_token, token_digest = generate_session_token()
    expires_at = session_expiry(settings.SESSION_TTL_HOURS)
    now = datetime.now(timezone.utc)

    session_row = UserSession(
        user_id=user.id,
        token_hash=token_digest,
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent", "")[:512],
        expires_at=expires_at,
    )
    user.last_login_at = now
    db.add(session_row)
    db.flush()

    record_audit(
        db,
        action="LOGIN",
        entity_type="user",
        user_id=user.id,
        entity_id=user.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()

    response.set_cookie(
        key=settings.SESSION_COOKIE_NAME,
        value=raw_token,
        httponly=True,
        samesite=settings.SESSION_COOKIE_SAMESITE,
        secure=settings.SESSION_COOKIE_SECURE,
        max_age=settings.SESSION_TTL_HOURS * 3600,
        path="/",
    )

    ctx = load_user_context(db, user, session_row.id)
    return _build_user_profile(db, ctx)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    request: Request,
    response: Response,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revoke current session and clear the session cookie."""
    now = datetime.now(timezone.utc)
    db.execute(
        update(UserSession)
        .where(UserSession.id == ctx.session_id)
        .values(revoked_at=now)
    )
    record_audit(
        db,
        action="LOGOUT",
        entity_type="user",
        user_id=ctx.user.id,
        entity_id=ctx.user.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()

    settings = get_settings()
    response.delete_cookie(key=settings.SESSION_COOKIE_NAME, path="/")


@router.get("/me", response_model=AuthenticatedUserResponse)
def get_me(
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return the currently authenticated user, roles, permissions, and assigned sections."""
    return _build_user_profile(db, ctx)


@router.post("/change-password", status_code=status.HTTP_200_OK)
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    ctx: UserContext = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Change the authenticated user's password and revoke other active sessions."""
    if not verify_password(payload.current_password, ctx.user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Current password is incorrect.",
        )

    strength_error = validate_password_strength(payload.new_password)
    if strength_error:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=strength_error)

    ctx.user.password_hash = hash_password(payload.new_password)
    ctx.user.must_change_password = False

    now = datetime.now(timezone.utc)
    db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == ctx.user.id,
            UserSession.id != ctx.session_id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )

    record_audit(
        db,
        action="PASSWORD_CHANGED",
        entity_type="user",
        user_id=ctx.user.id,
        entity_id=ctx.user.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"message": "Password updated successfully."}
