import uuid
from datetime import datetime

from pydantic import BaseModel, Field


class LoginRequest(BaseModel):
    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class SectionBrief(BaseModel):
    id: uuid.UUID
    code: str
    name: str


class AuthenticatedUserResponse(BaseModel):
    id: uuid.UUID
    username: str
    email: str | None
    full_name: str
    is_active: bool
    must_change_password: bool
    last_login_at: datetime | None
    roles: list[str]
    permissions: list[str]
    sections: list[SectionBrief]
