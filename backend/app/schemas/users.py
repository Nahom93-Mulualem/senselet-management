import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class PermissionOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    description: str | None
    category: str


class RoleOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str | None
    is_system_role: bool
    permissions: list[str]


class RoleCreate(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    description: str | None = None
    permission_codes: list[str] = Field(default_factory=list)


class RolePermissionsUpdate(BaseModel):
    permission_codes: list[str]


class UserCreate(BaseModel):
    username: str = Field(min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9._-]+$")
    email: str | None = Field(default=None, max_length=255)
    full_name: str = Field(min_length=2, max_length=150)
    password: str = Field(min_length=8, max_length=128)
    is_active: bool = True
    must_change_password: bool = False
    role_ids: list[uuid.UUID] = Field(default_factory=list)
    section_ids: list[uuid.UUID] = Field(default_factory=list)


class UserUpdate(BaseModel):
    email: str | None = Field(default=None, max_length=255)
    full_name: str | None = Field(default=None, min_length=2, max_length=150)
    is_active: bool | None = None
    role_ids: list[uuid.UUID] | None = None
    section_ids: list[uuid.UUID] | None = None


class AdminResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)
    must_change_password: bool = False


class UserSectionOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str


class UserOut(BaseModel):
    id: uuid.UUID
    username: str
    email: str | None
    full_name: str
    is_active: bool
    must_change_password: bool
    last_login_at: datetime | None
    created_at: datetime
    roles: list[RoleOut]
    sections: list[UserSectionOut]
