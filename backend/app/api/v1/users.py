import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.core.auth import UserContext, require_permission
from app.core.security import hash_password, validate_password_strength
from app.db.models import (
    Permission,
    Role,
    RolePermission,
    Section,
    User,
    UserRole,
    UserSection,
    UserSession,
)
from app.db.session import get_db
from app.schemas.users import (
    AdminResetPasswordRequest,
    PermissionOut,
    RoleCreate,
    RoleOut,
    RolePermissionsUpdate,
    UserCreate,
    UserOut,
    UserSectionOut,
    UserUpdate,
)
from app.services.audit import record_audit

router = APIRouter(tags=["Users & RBAC"])


def _role_to_out(db: Session, role: Role) -> RoleOut:
    perm_codes = list(
        db.scalars(
            select(Permission.code)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .where(RolePermission.role_id == role.id)
            .order_by(Permission.code)
        ).all()
    )
    return RoleOut(
        id=role.id,
        name=role.name,
        description=role.description,
        is_system_role=role.is_system_role,
        permissions=perm_codes,
    )


def _user_to_out(db: Session, user: User) -> UserOut:
    roles = list(
        db.scalars(
            select(Role)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(UserRole.user_id == user.id)
            .order_by(Role.name)
        ).all()
    )
    sections = list(
        db.scalars(
            select(Section)
            .join(UserSection, UserSection.section_id == Section.id)
            .where(UserSection.user_id == user.id)
            .order_by(Section.name)
        ).all()
    )
    return UserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        is_active=user.is_active,
        must_change_password=user.must_change_password,
        last_login_at=user.last_login_at,
        created_at=user.created_at,
        roles=[_role_to_out(db, r) for r in roles],
        sections=[UserSectionOut(id=s.id, code=s.code, name=s.name) for s in sections],
    )


def _sync_user_roles_and_sections(
    db: Session,
    *,
    user_id: uuid.UUID,
    actor_id: uuid.UUID,
    role_ids: list[uuid.UUID] | None,
    section_ids: list[uuid.UUID] | None,
) -> None:
    if role_ids is not None:
        unique_roles = set(role_ids)
        if unique_roles:
            existing_count = len(db.scalars(select(Role.id).where(Role.id.in_(unique_roles))).all())
            if existing_count != len(unique_roles):
                raise HTTPException(status_code=400, detail="One or more role IDs do not exist.")
        db.execute(delete(UserRole).where(UserRole.user_id == user_id))
        for rid in unique_roles:
            db.add(UserRole(user_id=user_id, role_id=rid, assigned_by=actor_id))

    if section_ids is not None:
        unique_sections = set(section_ids)
        if unique_sections:
            existing_count = len(db.scalars(select(Section.id).where(Section.id.in_(unique_sections))).all())
            if existing_count != len(unique_sections):
                raise HTTPException(status_code=400, detail="One or more section IDs do not exist.")
        db.execute(delete(UserSection).where(UserSection.user_id == user_id))
        for sid in unique_sections:
            db.add(UserSection(user_id=user_id, section_id=sid))


@router.get("/users", response_model=list[UserOut])
def list_users(
    ctx: UserContext = Depends(require_permission("users.manage")),
    db: Session = Depends(get_db),
):
    users = db.scalars(select(User).order_by(User.full_name, User.username)).all()
    return [_user_to_out(db, u) for u in users]


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: UserCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("users.manage")),
    db: Session = Depends(get_db),
):
    username = payload.username.strip().lower()
    if db.scalar(select(User).where(User.username == username)):
        raise HTTPException(status_code=409, detail="Username is already taken.")

    email = payload.email.strip().lower() if payload.email else None
    if email and db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Email is already registered.")

    strength_error = validate_password_strength(payload.password)
    if strength_error:
        raise HTTPException(status_code=400, detail=strength_error)

    user = User(
        username=username,
        email=email,
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        is_active=payload.is_active,
        must_change_password=payload.must_change_password,
    )
    db.add(user)
    db.flush()

    _sync_user_roles_and_sections(
        db,
        user_id=user.id,
        actor_id=ctx.user.id,
        role_ids=payload.role_ids,
        section_ids=payload.section_ids,
    )

    record_audit(
        db,
        action="USER_CREATED",
        entity_type="user",
        user_id=ctx.user.id,
        entity_id=user.id,
        details={"username": user.username, "role_count": len(payload.role_ids)},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(user)
    return _user_to_out(db, user)


@router.patch("/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: uuid.UUID,
    payload: UserUpdate,
    request: Request,
    ctx: UserContext = Depends(require_permission("users.manage")),
    db: Session = Depends(get_db),
):
    user = db.scalar(select(User).where(User.id == user_id))
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if user.id == ctx.user.id and payload.is_active is False:
        raise HTTPException(status_code=400, detail="You cannot deactivate your own active account.")

    if payload.email is not None:
        normalized_email = payload.email.strip().lower() or None
        if normalized_email:
            clash = db.scalar(select(User).where(User.email == normalized_email, User.id != user.id))
            if clash:
                raise HTTPException(status_code=409, detail="Email is already in use.")
        user.email = normalized_email

    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()

    if payload.is_active is not None:
        user.is_active = payload.is_active
        if not payload.is_active:
            db.execute(
                update(UserSession)
                .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
                .values(revoked_at=datetime.now(timezone.utc))
            )

    _sync_user_roles_and_sections(
        db,
        user_id=user.id,
        actor_id=ctx.user.id,
        role_ids=payload.role_ids,
        section_ids=payload.section_ids,
    )

    record_audit(
        db,
        action="USER_UPDATED",
        entity_type="user",
        user_id=ctx.user.id,
        entity_id=user.id,
        details={"is_active": user.is_active},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    db.refresh(user)
    return _user_to_out(db, user)


@router.post("/users/{user_id}/reset-password", status_code=status.HTTP_200_OK)
def admin_reset_password(
    user_id: uuid.UUID,
    payload: AdminResetPasswordRequest,
    request: Request,
    ctx: UserContext = Depends(require_permission("users.manage")),
    db: Session = Depends(get_db),
):
    user = db.scalar(select(User).where(User.id == user_id))
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    strength_error = validate_password_strength(payload.new_password)
    if strength_error:
        raise HTTPException(status_code=400, detail=strength_error)

    user.password_hash = hash_password(payload.new_password)
    user.must_change_password = payload.must_change_password
    db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
        .values(revoked_at=datetime.now(timezone.utc))
    )

    record_audit(
        db,
        action="USER_PASSWORD_RESET",
        entity_type="user",
        user_id=ctx.user.id,
        entity_id=user.id,
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return {"message": f"Password reset for {user.username}."}


@router.get("/permissions", response_model=list[PermissionOut])
def list_permissions(
    ctx: UserContext = Depends(require_permission("users.manage", "roles.manage")),
    db: Session = Depends(get_db),
):
    perms = db.scalars(select(Permission).order_by(Permission.category, Permission.code)).all()
    return [
        PermissionOut(
            id=p.id,
            code=p.code,
            name=p.name,
            description=p.description,
            category=p.category,
        )
        for p in perms
    ]


@router.get("/roles", response_model=list[RoleOut])
def list_roles(
    ctx: UserContext = Depends(require_permission("users.manage", "roles.manage")),
    db: Session = Depends(get_db),
):
    roles = db.scalars(select(Role).order_by(Role.name)).all()
    return [_role_to_out(db, r) for r in roles]


@router.post("/roles", response_model=RoleOut, status_code=status.HTTP_201_CREATED)
def create_role(
    payload: RoleCreate,
    request: Request,
    ctx: UserContext = Depends(require_permission("roles.manage")),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()
    if db.scalar(select(Role).where(Role.name == name)):
        raise HTTPException(status_code=409, detail="Role name already exists.")

    perms = list(db.scalars(select(Permission).where(Permission.code.in_(payload.permission_codes))).all())
    if len(perms) != len(set(payload.permission_codes)):
        raise HTTPException(status_code=400, detail="One or more permission codes are invalid.")

    role = Role(name=name, description=payload.description, is_system_role=False)
    db.add(role)
    db.flush()

    for perm in perms:
        db.add(RolePermission(role_id=role.id, permission_id=perm.id))

    record_audit(
        db,
        action="ROLE_CREATED",
        entity_type="role",
        user_id=ctx.user.id,
        entity_id=role.id,
        details={"name": role.name, "permissions": payload.permission_codes},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return _role_to_out(db, role)


@router.put("/roles/{role_id}/permissions", response_model=RoleOut)
def update_role_permissions(
    role_id: uuid.UUID,
    payload: RolePermissionsUpdate,
    request: Request,
    ctx: UserContext = Depends(require_permission("roles.manage")),
    db: Session = Depends(get_db),
):
    role = db.scalar(select(Role).where(Role.id == role_id))
    if not role:
        raise HTTPException(status_code=404, detail="Role not found.")

    unique_codes = set(payload.permission_codes)
    perms = list(db.scalars(select(Permission).where(Permission.code.in_(unique_codes))).all()) if unique_codes else []
    if len(perms) != len(unique_codes):
        raise HTTPException(status_code=400, detail="One or more permission codes are invalid.")

    db.execute(delete(RolePermission).where(RolePermission.role_id == role.id))
    for perm in perms:
        db.add(RolePermission(role_id=role.id, permission_id=perm.id))

    record_audit(
        db,
        action="ROLE_PERMISSIONS_UPDATED",
        entity_type="role",
        user_id=ctx.user.id,
        entity_id=role.id,
        details={"role": role.name, "permissions": sorted(unique_codes)},
        ip_address=request.client.host if request.client else None,
    )
    db.commit()
    return _role_to_out(db, role)
