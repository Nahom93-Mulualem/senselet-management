import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.db.models import ProjectStatus


class SectionCreate(BaseModel):
    code: str = Field(min_length=2, max_length=8, pattern=r"^[A-Za-z0-9]+$")
    name: str = Field(min_length=2, max_length=120)
    description: str | None = None
    is_restricted_domain: bool = False


class SectionUpdate(BaseModel):
    code: str | None = Field(default=None, min_length=2, max_length=8, pattern=r"^[A-Za-z0-9]+$")
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = None
    is_active: bool | None = None
    is_restricted_domain: bool | None = None


class SectionOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    description: str | None
    is_active: bool
    is_restricted_domain: bool
    project_count: int = 0
    document_count: int = 0
    created_at: datetime


class ProjectCreate(BaseModel):
    section_id: uuid.UUID
    code: str = Field(min_length=2, max_length=8, pattern=r"^[A-Za-z0-9]+$")
    name: str = Field(min_length=2, max_length=160)
    reference_number: str | None = Field(default=None, max_length=80)
    status: ProjectStatus = ProjectStatus.ACTIVE
    description: str | None = None


class ProjectUpdate(BaseModel):
    section_id: uuid.UUID | None = None
    code: str | None = Field(default=None, min_length=2, max_length=8, pattern=r"^[A-Za-z0-9]+$")
    name: str | None = Field(default=None, min_length=2, max_length=160)
    reference_number: str | None = Field(default=None, max_length=80)
    status: ProjectStatus | None = None
    description: str | None = None


class ProjectOut(BaseModel):
    id: uuid.UUID
    section_id: uuid.UUID
    section_name: str
    section_code: str
    code: str
    name: str
    reference_number: str | None
    status: ProjectStatus
    description: str | None
    document_count: int = 0
    created_at: datetime
    updated_at: datetime


class EthiopianYearCreate(BaseModel):
    year_ec: int = Field(ge=1900, le=2200)
    label: str | None = Field(default=None, max_length=32)


class EthiopianYearOut(BaseModel):
    id: uuid.UUID
    year_ec: int
    label: str
    is_active: bool


class DocumentTypeCreate(BaseModel):
    code: str = Field(min_length=2, max_length=48, pattern=r"^[A-Za-z0-9_-]+$")
    name: str = Field(min_length=2, max_length=120)
    description: str | None = None


class DocumentTypeUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = None
    is_active: bool | None = None


class DocumentTypeOut(BaseModel):
    id: uuid.UUID
    code: str
    name: str
    description: str | None
    is_active: bool
