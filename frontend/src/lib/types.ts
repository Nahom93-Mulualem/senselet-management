export interface SectionBrief {
  id: string;
  code: string;
  name: string;
}

export interface AuthenticatedUser {
  id: string;
  username: string;
  email: string | null;
  full_name: string;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  roles: string[];
  permissions: string[];
  sections: SectionBrief[];
}

export interface PermissionItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  category: string;
}

export interface RoleItem {
  id: string;
  name: string;
  description: string | null;
  is_system_role: boolean;
  permissions: string[];
}

export interface UserItem {
  id: string;
  username: string;
  email: string | null;
  full_name: string;
  is_active: boolean;
  must_change_password: boolean;
  last_login_at: string | null;
  created_at: string;
  roles: RoleItem[];
  sections: SectionBrief[];
}

export interface SectionItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
  is_restricted_domain: boolean;
  project_count: number;
  document_count: number;
  created_at: string;
}

export type ProjectStatus = "active" | "completed";

export interface ProjectItem {
  id: string;
  section_id: string;
  section_name: string;
  section_code: string;
  code: string;
  name: string;
  reference_number: string | null;
  status: ProjectStatus;
  description: string | null;
  document_count: number;
  created_at: string;
  updated_at: string;
}

export interface EthiopianYearItem {
  id: string;
  year_ec: number;
  label: string;
  is_active: boolean;
}

export interface DocumentTypeItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  is_active: boolean;
}

export type ConfidentialityLevel =
  | "Public"
  | "Internal"
  | "Restricted"
  | "Highly Confidential";

export type DigitizationStatus =
  | "Identified"
  | "Scanned"
  | "Uploaded"
  | "OCR_Completed"
  | "Verified"
  | "Archived";

export type OCRStatus =
  | "Pending"
  | "Processing"
  | "Completed"
  | "Failed"
  | "Requires Review";

export interface DocumentListItem {
  id: string;
  document_uid: string;
  canonical_name: string;
  title: string;
  reference_number: string | null;
  ec_year: number;
  ec_month: number | null;
  ec_day: number | null;
  gregorian_date: string | null;
  section_id: string;
  section_name: string;
  section_code: string;
  primary_project_id: string | null;
  primary_project_code?: string | null;
  primary_project_name: string | null;
  document_type_id: string;
  document_type_name: string;
  confidentiality_level: ConfidentialityLevel;
  digitization_status: DigitizationStatus;
  ocr_status: OCRStatus | null;
  file_count: number;
  is_active: boolean;
  is_flagged_mistaken?: boolean;
  mistaken_reason?: string | null;
  flagged_at?: string | null;
  created_at: string;
}

export interface DocumentListResponse {
  items: DocumentListItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface DocumentFileItem {
  id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  file_size_bytes: number;
  sha256_checksum: string;
  page_count: number | null;
  is_primary: boolean;
  ocr_result_id?: string | null;
  ocr_status: OCRStatus | null;
  uploaded_at: string;
}

export interface DocumentCapabilities {
  can_view: boolean;
  can_download: boolean;
  can_edit_metadata: boolean;
  can_verify_ocr: boolean;
  can_flag_mistaken: boolean;
  can_deactivate: boolean;
}

export interface DocumentDetail {
  id: string;
  document_uid: string;
  canonical_name: string;
  title: string;
  reference_number: string | null;
  description: string | null;
  ethiopian_year_id: string;
  ec_year: number;
  ec_month: number | null;
  ec_day: number | null;
  gregorian_date: string | null;
  section_id: string;
  section_name: string;
  section_code: string;
  primary_project_id: string | null;
  projects: {
    id: string;
    code: string;
    name: string;
    reference_number: string | null;
    section_name: string;
    section_code: string;
  }[];
  document_type_id: string;
  document_type_name: string;
  confidentiality_level: ConfidentialityLevel;
  digitization_status: DigitizationStatus;
  is_active: boolean;
  is_flagged_mistaken?: boolean;
  mistaken_reason?: string | null;
  flagged_by_name?: string | null;
  flagged_at?: string | null;
  deactivated_by_name?: string | null;
  deactivated_at?: string | null;
  deactivation_reason?: string | null;
  verified_by_name?: string | null;
  verified_at?: string | null;
  created_at: string;
  updated_at: string;
  files: DocumentFileItem[];
  ocr_result_id: string | null;
  ocr_status: OCRStatus | null;
  ocr_text: string | null;
  ocr_confidence: number | null;
  needs_manual_review: boolean;
  ocr_error: string | null;
  capabilities: DocumentCapabilities;
}

export interface OCREngineStatus {
  available: boolean;
  tesseract_cmd: string | null;
  languages: string[];
  has_eng: boolean;
  has_amh: boolean;
  confidence_threshold: number;
  error: string | null;
}

export interface OCRQueueItem {
  ocr_result_id: string;
  document_id: string;
  document_uid: string;
  title: string;
  ec_year: number;
  section_id: string;
  section_name: string;
  original_filename: string;
  mime_type: string;
  status: OCRStatus;
  language_hint: string;
  confidence_score: number | null;
  needs_manual_review: boolean;
  error_message: string | null;
  processed_at: string | null;
  updated_at: string;
}

export interface OCRQueueResponse {
  items: OCRQueueItem[];
  total: number;
  counts_by_status: Record<string, number>;
}

export interface OCRReviewHistoryItem {
  id: string;
  reviewer_id: string | null;
  reviewer_name: string | null;
  previous_text: string | null;
  updated_text: string;
  review_note: string | null;
  created_at: string;
}

export interface DetectedDate {
  raw_text: string;
  calendar: "EC" | "GC" | "AMBIGUOUS";
  ec_year: number | null;
  ec_month: number | null;
  ec_day: number | null;
  gregorian_date: string | null;
  display_label: string;
}

export interface LowConfidenceWord {
  word: string;
  confidence: number;
  page: number;
}

export interface OCRResultDetail {
  id: string;
  document_id: string;
  document_file_id: string;
  status: OCRStatus;
  language_hint: string;
  extracted_text_raw: string | null;
  extracted_text_corrected: string | null;
  confidence_score: number | null;
  needs_manual_review: boolean;
  extraction_source?: "embedded_pdf" | "tesseract" | "mixed" | string | null;
  page_count?: number | null;
  low_confidence_words?: LowConfidenceWord[];
  error_message: string | null;
  processed_at: string | null;
  updated_at: string;
  digitization_status: DigitizationStatus;
  history: OCRReviewHistoryItem[];
  detected_dates?: DetectedDate[];
}

export interface SearchResultItem {
  id: string;
  document_uid: string;
  canonical_name: string;
  title: string;
  reference_number: string | null;
  ec_year: number;
  ec_month: number | null;
  ec_day: number | null;
  gregorian_date: string | null;
  section_id: string;
  section_name: string;
  section_code: string;
  primary_project_id: string | null;
  primary_project_code?: string | null;
  primary_project_name: string | null;
  document_type_id: string;
  document_type_name: string;
  confidentiality_level: ConfidentialityLevel;
  digitization_status: DigitizationStatus;
  ocr_status: OCRStatus | null;
  matched_in: string[];
  snippet: string | null;
  relevance_score: number;
  created_at: string;
}

export interface SearchResponse {
  items: SearchResultItem[];
  total: number;
  page: number;
  page_size: number;
  query: string | null;
}

export interface YearCountItem {
  ec_year: number;
  label: string;
  count: number;
}

export interface SectionCountItem {
  section_id: string;
  section_code: string;
  section_name: string;
  count: number;
}

export interface ProjectCountItem {
  project_id: string;
  project_code: string;
  project_name: string;
  section_code: string;
  section_name: string;
  count: number;
}

export interface RecentActivityItem {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  document_id: string | null;
  actor_username: string | null;
  actor_name: string | null;
  created_at: string;
}

export interface DashboardSummary {
  scope: "organization" | "section";
  total_registered_documents: number;
  total_scanned_or_uploaded: number;
  documents_pending_ocr: number;
  documents_requiring_verification: number;
  documents_verified: number;
  digitization_completion_pct: number;
  by_year: YearCountItem[];
  by_section: SectionCountItem[];
  by_project: ProjectCountItem[];
  by_digitization_status: Record<string, number>;
  recent_activities: RecentActivityItem[];
}

export interface DigitizationProgressRow {
  ec_year: number;
  section_id: string;
  section_code: string;
  section_name: string;
  total_identified: number;
  scanned_count: number;
  uploaded_count: number;
  ocr_completed_count: number;
  verified_count: number;
  pending_digitization_count: number;
  completion_pct: number;
}

export interface DigitizationReport {
  scope: "organization" | "section";
  totals: DigitizationProgressRow | null;
  rows: DigitizationProgressRow[];
}

export interface AuditLogItem {
  id: string;
  user_id: string | null;
  username: string | null;
  full_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  document_id: string | null;
  details: Record<string, unknown> | null;
  ip_address: string | null;
  created_at: string;
}

export interface AuditLogListResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  page_size: number;
}

export type BackupType = "database" | "files" | "full";
export type BackupStatus = "in_progress" | "completed" | "failed" | "verified" | "restored";

export interface BackupRecordItem {
  id: string;
  backup_type: BackupType;
  storage_tier: string;
  file_path: string;
  size_bytes: number | null;
  checksum: string | null;
  status: BackupStatus;
  initiated_by: string | null;
  initiated_by_name: string | null;
  verified_at: string | null;
  notes: string | null;
  created_at: string;
}

export interface BackupOverview {
  total_backups: number;
  verified_backups: number;
  failed_backups: number;
  secondary_nas_configured: boolean;
  records: BackupRecordItem[];
}
