"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Info,
  RotateCcw,
  Upload,
} from "lucide-react";
import {
  StatusBadge,
  confidentialityTone,
  ocrStatusTone,
} from "@/components/StatusBadge";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ecYearGregorianRange, formatEcDisplay } from "@/lib/ethiopian-calendar";
import type {
  DocumentListItem,
  DocumentListResponse,
  DocumentTypeItem,
  EthiopianYearItem,
  SectionItem,
} from "@/lib/types";

interface SampleArchiveRow extends DocumentListItem {
  sample_file_kind: "pdf" | "image" | "boq";
}

const SAMPLE_ARCHIVE_ROWS: SampleArchiveRow[] = [
  {
    id: "sample-1",
    document_uid: "CDADMS-2001EC-ENG-0001",
    canonical_name: "2001EC_Engineering_ProjectA_BOQ_001",
    title: "Main Access Road & Culvert Bill of Quantities",
    reference_number: "ENG-BOQ-001",
    ec_year: 2001,
    ec_month: 3,
    ec_day: 14,
    gregorian_date: "2008-11-23",
    section_id: "sec-eng",
    section_name: "Engineering",
    section_code: "ENG",
    primary_project_id: "proj-a",
    primary_project_name: "Project A — Quarry Access",
    document_type_id: "dt-boq",
    document_type_name: "Bills of Quantities (BOQ)",
    confidentiality_level: "Internal",
    digitization_status: "Verified",
    ocr_status: "Completed",
    file_count: 2,
    is_active: true,
    created_at: "2026-12-10T09:15:00Z",
    sample_file_kind: "boq",
  },
  {
    id: "sample-2",
    document_uid: "CDADMS-2008EC-ENG-0014",
    canonical_name: "2008EC_Engineering_BridgeB_Structural_014",
    title: "የ2008 ዓ.ም. የምህንድስና መዋቅራዊ ንድፍ እና መግለጫ",
    reference_number: "ENG-STR-014",
    ec_year: 2008,
    ec_month: 7,
    ec_day: 21,
    gregorian_date: "2016-03-30",
    section_id: "sec-eng",
    section_name: "Engineering",
    section_code: "ENG",
    primary_project_id: "proj-b",
    primary_project_name: "Bridge B Expansion",
    document_type_id: "dt-str",
    document_type_name: "Structural drawings",
    confidentiality_level: "Internal",
    digitization_status: "OCR_Completed",
    ocr_status: "Requires Review",
    file_count: 1,
    is_active: true,
    created_at: "2026-12-11T11:30:00Z",
    sample_file_kind: "image",
  },
  {
    id: "sample-3",
    document_uid: "CDADMS-2011EC-CBP-0007",
    canonical_name: "2011EC_Crusher_PlantEast_AssetRegister_007",
    title: "Crusher Plant Equipment & Calibration Log",
    reference_number: "CBP-AST-007",
    ec_year: 2011,
    ec_month: 2,
    ec_day: 5,
    gregorian_date: "2018-10-15",
    section_id: "sec-cbp",
    section_name: "Crusher and Batching Plant",
    section_code: "CBP",
    primary_project_id: "proj-east",
    primary_project_name: "East Batching Plant",
    document_type_id: "dt-asset",
    document_type_name: "Asset registers",
    confidentiality_level: "Public",
    digitization_status: "Verified",
    ocr_status: "Completed",
    file_count: 3,
    is_active: true,
    created_at: "2026-12-12T14:00:00Z",
    sample_file_kind: "pdf",
  },
  {
    id: "sample-4",
    document_uid: "CDADMS-2014EC-PUR-0029",
    canonical_name: "2014EC_Purchase_General_PurchaseOrder_029",
    title: "Bulk Cement & Aggregate Purchase Order Bundle",
    reference_number: "PUR-PO-029",
    ec_year: 2014,
    ec_month: 9,
    ec_day: 11,
    gregorian_date: "2022-05-19",
    section_id: "sec-pur",
    section_name: "Purchase",
    section_code: "PUR",
    primary_project_id: null,
    primary_project_name: null,
    document_type_id: "dt-po",
    document_type_name: "Purchase orders",
    confidentiality_level: "Restricted",
    digitization_status: "Uploaded",
    ocr_status: "Pending",
    file_count: 1,
    is_active: true,
    created_at: "2026-12-14T08:45:00Z",
    sample_file_kind: "pdf",
  },
  {
    id: "sample-5",
    document_uid: "CDADMS-2016EC-FIN-0042",
    canonical_name: "2016EC_Finance_Audit_FinancialLedger_042",
    title: "Annual Audited Financial Ledger Summary",
    reference_number: "FIN-LDG-042",
    ec_year: 2016,
    ec_month: 11,
    ec_day: 29,
    gregorian_date: "2024-08-05",
    section_id: "sec-fin",
    section_name: "Finance",
    section_code: "FIN",
    primary_project_id: null,
    primary_project_name: null,
    document_type_id: "dt-fin",
    document_type_name: "Financial ledgers",
    confidentiality_level: "Highly Confidential",
    digitization_status: "OCR_Completed",
    ocr_status: "Failed",
    file_count: 1,
    is_active: true,
    created_at: "2026-12-15T16:20:00Z",
    sample_file_kind: "pdf",
  },
  {
    id: "sample-6",
    document_uid: "CDADMS-2018EC-TRN-0018",
    canonical_name: "2018EC_Transport_Fleet_Reports_018",
    title: "Heavy Fleet Fuel & Dispatch Quarterly Report",
    reference_number: "TRN-RPT-018",
    ec_year: 2018,
    ec_month: 4,
    ec_day: 8,
    gregorian_date: "2025-12-17",
    section_id: "sec-trn",
    section_name: "Transport and Logistics",
    section_code: "TRN",
    primary_project_id: "proj-fleet",
    primary_project_name: "Fleet Operations 2018",
    document_type_id: "dt-rep",
    document_type_name: "Reports",
    confidentiality_level: "Internal",
    digitization_status: "Verified",
    ocr_status: "Completed",
    file_count: 1,
    is_active: true,
    created_at: "2026-12-16T10:10:00Z",
    sample_file_kind: "pdf",
  },
];

const SAMPLE_SECTIONS = [
  "Engineering",
  "Crusher and Batching Plant",
  "Store",
  "Purchase",
  "Finance",
  "HR",
  "Transport and Logistics",
];

const SAMPLE_DOC_TYPES = [
  "Bills of Quantities (BOQ)",
  "Structural drawings",
  "Asset registers",
  "Purchase orders",
  "Financial ledgers",
  "Reports",
];

function FileTypeIcon({ doc }: { doc: DocumentListItem }) {
  const sampleKind = (doc as SampleArchiveRow).sample_file_kind;
  const typeLow = doc.document_type_name.toLowerCase();
  if (sampleKind === "image" || typeLow.includes("drawing")) {
    return <FileImage className="w-[18px] h-[18px] text-[#5A6677] shrink-0" />;
  }
  if (sampleKind === "boq" || typeLow.includes("boq") || typeLow.includes("ledger")) {
    return <FileSpreadsheet className="w-[18px] h-[18px] text-[#5A6677] shrink-0" />;
  }
  return <FileText className="w-[18px] h-[18px] text-[#5A6677] shrink-0" />;
}

export function ArchiveView({ sampleOnly = false }: { sampleOnly?: boolean }) {
  const searchParams = useSearchParams();
  const initialQuery = searchParams.get("q") || "";
  const { hasPermission } = useAuth();
  const canUpload = sampleOnly ? true : hasPermission("documents.upload");

  const [liveItems, setLiveItems] = useState<DocumentListItem[]>([]);
  const [liveTotal, setLiveTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [q, setQ] = useState(initialQuery);
  const [ecYear, setEcYear] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [docTypeFilter, setDocTypeFilter] = useState("");
  const [confidentiality, setConfidentiality] = useState("");
  const [recordState, setRecordState] = useState<"active" | "flagged" | "deactivated">("active");
  const [calendarMode, setCalendarMode] = useState<"EC" | "GC">("EC");

  const [useSampleData, setUseSampleData] = useState(true);

  const [years, setYears] = useState<EthiopianYearItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeItem[]>([]);

  const [loading, setLoading] = useState(!sampleOnly);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQ(searchParams.get("q") || "");
    setPage(1);
  }, [searchParams]);

  useEffect(() => {
    if (sampleOnly) return;
    Promise.all([
      apiFetch<EthiopianYearItem[]>("/ethiopian-years"),
      apiFetch<SectionItem[]>("/sections"),
      apiFetch<DocumentTypeItem[]>("/document-types"),
    ])
      .then(([y, s, dt]) => {
        setYears(y);
        setSections(s);
        setDocTypes(dt);
      })
      .catch(() => {
        // Non-fatal reference filter load
      });
  }, [sampleOnly]);

  const loadDocuments = useCallback(async () => {
    if (sampleOnly) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", String(pageSize));
      if (q.trim()) params.set("q", q.trim());
      if (ecYear) params.set("ec_year", ecYear);
      if (sectionFilter) params.set("section_id", sectionFilter);
      if (docTypeFilter) params.set("document_type_id", docTypeFilter);
      if (confidentiality) params.set("confidentiality_level", confidentiality);
      params.set("record_state", recordState);

      const res = await apiFetch<DocumentListResponse>(`/documents?${params.toString()}`);
      setLiveItems(res.items);
      setLiveTotal(res.total);
      if (res.total > 0 || recordState !== "active") {
        setUseSampleData(false);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load archive records.");
    } finally {
      setLoading(false);
    }
  }, [sampleOnly, page, q, ecYear, sectionFilter, docTypeFilter, confidentiality, recordState]);

  useEffect(() => {
    loadDocuments();
  }, [loadDocuments]);

  const filteredSampleRows = useMemo(() => {
    const queryLow = q.trim().toLowerCase();
    return SAMPLE_ARCHIVE_ROWS.filter((row) => {
      if (ecYear && String(row.ec_year) !== ecYear) return false;
      if (sectionFilter) {
        const secObj = sections.find((s) => s.id === sectionFilter);
        const targetName = secObj ? secObj.name : sectionFilter;
        if (row.section_name !== targetName) return false;
      }
      if (docTypeFilter) {
        const dtObj = docTypes.find((dt) => dt.id === docTypeFilter);
        const targetType = dtObj ? dtObj.name : docTypeFilter;
        if (row.document_type_name !== targetType) return false;
      }
      if (confidentiality && row.confidentiality_level !== confidentiality) return false;
      if (queryLow) {
        const haystack = [
          row.document_uid,
          row.title,
          row.reference_number || "",
          row.section_name,
          row.primary_project_name || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(queryLow)) return false;
      }
      return true;
    });
  }, [q, ecYear, sectionFilter, docTypeFilter, confidentiality, sections, docTypes]);

  const activeSampleMode = sampleOnly || useSampleData;
  const canDeactivateOrRestore = hasPermission("documents.deactivate");
  const displayedItems = activeSampleMode ? filteredSampleRows : liveItems;
  const displayedTotal = activeSampleMode ? filteredSampleRows.length : liveTotal;
  const totalPages = Math.max(1, Math.ceil(displayedTotal / pageSize));

  function handleClearFilters() {
    setQ("");
    setEcYear("");
    setSectionFilter("");
    setDocTypeFilter("");
    setConfidentiality("");
    setRecordState("active");
    setPage(1);
  }

  return (
    <div className="space-y-6">
      {/* Page Header: 24/32 semibold + one primary button */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-[24px] leading-[32px] font-semibold text-[#16202E]">
            Document Archive
          </h1>
          <p className="text-[15px] leading-[24px] text-[#5A6677] mt-1">
            Organized historical and current company records across 2001–2019+ E.C.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {!sampleOnly && (
            <button
              type="button"
              onClick={() => setUseSampleData((prev) => !prev)}
              className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer"
            >
              <Eye className="w-[18px] h-[18px] text-[#5A6677]" />
              <span>{useSampleData ? "Show Live Database" : "Preview Sample Data"}</span>
            </button>
          )}

          {canUpload ? (
            <Link
              href="/documents/upload"
              className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] text-[#FFFFFF] text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35"
            >
              <Upload className="w-[18px] h-[18px]" />
              <span>Upload Document</span>
            </Link>
          ) : (
            <button
              type="button"
              onClick={loadDocuments}
              className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] text-[#FFFFFF] text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer"
            >
              <RotateCcw className="w-[18px] h-[18px]" />
              <span>Refresh Archive</span>
            </button>
          )}
        </div>
      </div>

      {/* Clearly labeled sample data banner */}
      {activeSampleMode && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-[12px] bg-[#E8F0FD] border border-[#C6DAF9] text-[#16202E]">
          <div className="flex items-center gap-3 text-[15px] leading-[24px]">
            <Info className="w-[18px] h-[18px] text-[#1D5FD1] shrink-0" />
            <div>
              <span className="font-semibold text-[#1D5FD1]">Sample Data Preview: </span>
              <span>
                The rows below are clearly labeled sample records for layout review and are not stored in PostgreSQL.
              </span>
            </div>
          </div>
          <StatusBadge label="Sample Data" tone="primary" />
        </div>
      )}

      {/* Filter Bar Card */}
      <div className="cdadms-card space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label
              htmlFor="archive-filter-q"
              className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
            >
              Keyword, ID, or Reference
            </label>
            <input
              id="archive-filter-q"
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Title, UID, or ref no."
              className="w-full h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] placeholder:text-[#5A6677] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            />
          </div>

          <div>
            <label
              htmlFor="archive-filter-year"
              className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
            >
              Ethiopian Year
            </label>
            <select
              id="archive-filter-year"
              value={ecYear}
              onChange={(e) => {
                setEcYear(e.target.value);
                setPage(1);
              }}
              className="w-full h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            >
              <option value="">All Years</option>
              {(years.length > 0
                ? years.map((y) => ({ key: y.id, val: String(y.year_ec), label: y.label }))
                : Array.from({ length: 19 }, (_, i) => 2001 + i).map((yr) => ({
                    key: String(yr),
                    val: String(yr),
                    label: `${yr} E.C.`,
                  }))
              ).map((opt) => (
                <option key={opt.key} value={opt.val}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="archive-filter-section"
              className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
            >
              Section
            </label>
            <select
              id="archive-filter-section"
              value={sectionFilter}
              onChange={(e) => {
                setSectionFilter(e.target.value);
                setPage(1);
              }}
              className="w-full h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            >
              <option value="">All Sections</option>
              {(sections.length > 0
                ? sections.map((s) => ({ key: s.id, val: s.id, label: s.name }))
                : SAMPLE_SECTIONS.map((name) => ({ key: name, val: name, label: name }))
              ).map((opt) => (
                <option key={opt.key} value={opt.val}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="archive-filter-type"
              className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
            >
              Document Type
            </label>
            <select
              id="archive-filter-type"
              value={docTypeFilter}
              onChange={(e) => {
                setDocTypeFilter(e.target.value);
                setPage(1);
              }}
              className="w-full h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            >
              <option value="">All Document Types</option>
              {(docTypes.length > 0
                ? docTypes.map((dt) => ({ key: dt.id, val: dt.id, label: dt.name }))
                : SAMPLE_DOC_TYPES.map((name) => ({ key: name, val: name, label: name }))
              ).map((opt) => (
                <option key={opt.key} value={opt.val}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="archive-filter-conf"
              className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
            >
              Confidentiality
            </label>
            <select
              id="archive-filter-conf"
              value={confidentiality}
              onChange={(e) => {
                setConfidentiality(e.target.value);
                setPage(1);
              }}
              className="w-full h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            >
              <option value="">All Levels</option>
              <option value="Public">Public</option>
              <option value="Internal">Internal</option>
              <option value="Restricted">Restricted</option>
              <option value="Highly Confidential">Highly Confidential</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-[13px] leading-[18px] text-[#5A6677] tabular-nums">
            Showing {displayedItems.length} of {displayedTotal}{" "}
            {activeSampleMode ? "sample record(s)" : "authorized document(s)"}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!sampleOnly && (
              <div className="inline-flex items-center rounded-[8px] border border-[#E3E8EF] bg-[#F4F6F8] p-0.5 text-[13px]">
                <button
                  type="button"
                  onClick={() => {
                    setRecordState("active");
                    setPage(1);
                  }}
                  className={`h-[32px] px-3 rounded-[6px] font-medium cursor-pointer ${
                    recordState === "active"
                      ? "bg-[#FFFFFF] text-[#1D5FD1]"
                      : "text-[#5A6677] hover:text-[#16202E]"
                  }`}
                >
                  Active
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRecordState("flagged");
                    setPage(1);
                  }}
                  className={`h-[32px] px-3 rounded-[6px] font-medium cursor-pointer ${
                    recordState === "flagged"
                      ? "bg-[#FFFFFF] text-[#8A5300]"
                      : "text-[#5A6677] hover:text-[#16202E]"
                  }`}
                >
                  Flagged Mistaken
                </button>
                {canDeactivateOrRestore && (
                  <button
                    type="button"
                    onClick={() => {
                      setRecordState("deactivated");
                      setPage(1);
                    }}
                    className={`h-[32px] px-3 rounded-[6px] font-medium cursor-pointer ${
                      recordState === "deactivated"
                        ? "bg-[#FFFFFF] text-[#B42318]"
                        : "text-[#5A6677] hover:text-[#16202E]"
                    }`}
                  >
                    Deactivated
                  </button>
                )}
              </div>
            )}
            <div className="inline-flex items-center rounded-[8px] border border-[#E3E8EF] bg-[#F4F6F8] p-0.5 text-[13px]">
              <button
                type="button"
                onClick={() => setCalendarMode("EC")}
                className={`h-[32px] px-3 rounded-[6px] font-medium cursor-pointer ${
                  calendarMode === "EC"
                    ? "bg-[#FFFFFF] text-[#1D5FD1]"
                    : "text-[#5A6677] hover:text-[#16202E]"
                }`}
              >
                E.C. Dates
              </button>
              <button
                type="button"
                onClick={() => setCalendarMode("GC")}
                className={`h-[32px] px-3 rounded-[6px] font-medium cursor-pointer ${
                  calendarMode === "GC"
                    ? "bg-[#FFFFFF] text-[#1D5FD1]"
                    : "text-[#5A6677] hover:text-[#16202E]"
                }`}
              >
                G.C. Dates
              </button>
            </div>
            <button
              type="button"
              onClick={handleClearFilters}
              className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer"
            >
              <RotateCcw className="w-[18px] h-[18px] text-[#5A6677]" />
              <span>Clear Filters</span>
            </button>
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && !activeSampleMode && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-[12px] bg-[#FDE8E6] border border-[#F5C2BD] text-[15px] text-[#B42318]">
          <AlertCircle className="w-[18px] h-[18px] shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Archive Table Card */}
      <div className="bg-[#FFFFFF] border border-[#E3E8EF] rounded-[12px] shadow-[0_1px_3px_rgba(16,32,46,0.08)] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-[#F4F6F8] border-b border-[#E3E8EF]">
              <tr className="h-[44px] text-[13px] leading-[18px] font-medium text-[#5A6677]">
                <th className="px-4 font-medium">Document ID</th>
                <th className="px-4 font-medium">Document Title</th>
                <th className="px-4 font-medium">
                  {calendarMode === "EC" ? "Date (E.C. / G.C.)" : "Date (G.C. / E.C.)"}
                </th>
                <th className="px-4 font-medium">Section &amp; Project</th>
                <th className="px-4 font-medium">Confidentiality</th>
                <th className="px-4 font-medium">OCR Status</th>
                <th className="px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8EF] text-[15px] leading-[24px]">
              {loading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="h-[52px]">
                    <td className="px-4">
                      <div className="h-4 w-36 rounded-[4px] bg-[#E3E8EF]" />
                    </td>
                    <td className="px-4">
                      <div className="h-4 w-64 rounded-[4px] bg-[#E3E8EF]" />
                    </td>
                    <td className="px-4">
                      <div className="h-4 w-16 rounded-[4px] bg-[#E3E8EF]" />
                    </td>
                    <td className="px-4">
                      <div className="h-4 w-32 rounded-[4px] bg-[#E3E8EF]" />
                    </td>
                    <td className="px-4">
                      <div className="h-6 w-20 rounded-[8px] bg-[#E3E8EF]" />
                    </td>
                    <td className="px-4">
                      <div className="h-6 w-24 rounded-[8px] bg-[#E3E8EF]" />
                    </td>
                    <td className="px-4 text-right">
                      <div className="h-4 w-14 rounded-[4px] bg-[#E3E8EF] ml-auto" />
                    </td>
                  </tr>
                ))
              ) : displayedItems.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center">
                    <div className="max-w-md mx-auto flex flex-col items-center gap-3">
                      <BrandEmptyMark className="w-12 h-12" />
                      <div className="inline-flex items-center gap-2 text-[15px] leading-[24px] text-[#5A6677]">
                        <FolderOpen className="w-[18px] h-[18px] text-[#5A6677] shrink-0" />
                        <span>No archive documents match your current filters or section permissions.</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleClearFilters}
                        className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] cursor-pointer"
                      >
                        <RotateCcw className="w-[18px] h-[18px] text-[#5A6677]" />
                        <span>Reset Filters</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ) : (
                displayedItems.map((doc) => (
                  <tr key={doc.id} className="h-[52px] hover:bg-[#F8FAFC]">
                    <td className="px-4 py-2 font-mono text-[13px] leading-[18px] text-[#1D5FD1] whitespace-nowrap tabular-nums">
                      {doc.document_uid}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-3">
                        <FileTypeIcon doc={doc} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[#16202E] ethiopic-text truncate max-w-[300px]">
                              {doc.title}
                            </span>
                            {doc.is_flagged_mistaken && doc.is_active && (
                              <StatusBadge label="Flagged Mistaken" tone="warning" />
                            )}
                            {!doc.is_active && (
                              <StatusBadge label="Deactivated" tone="danger" />
                            )}
                          </div>
                          {doc.is_flagged_mistaken && doc.mistaken_reason && (
                            <div className="text-[12px] leading-[16px] text-[#8A5300] truncate max-w-[340px]">
                              Reason: {doc.mistaken_reason}
                            </div>
                          )}
                          <div className="text-[13px] leading-[18px] text-[#5A6677] tabular-nums">
                            {doc.document_type_name}
                            {doc.reference_number ? ` · Ref ${doc.reference_number}` : ""}
                            {` · ${doc.file_count} file(s)`}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap text-[#16202E] tabular-nums">
                      {calendarMode === "EC" ? (
                        <>
                          <div className="font-medium text-[#16202E]">
                            {formatEcDisplay(doc.ec_year, doc.ec_month, doc.ec_day)}
                          </div>
                          <div className="text-[12px] leading-[16px] text-[#5A6677]">
                            {doc.gregorian_date || ecYearGregorianRange(doc.ec_year)} G.C.
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="font-medium text-[#16202E]">
                            {doc.gregorian_date || ecYearGregorianRange(doc.ec_year)} G.C.
                          </div>
                          <div className="text-[12px] leading-[16px] text-[#5A6677]">
                            {formatEcDisplay(doc.ec_year, doc.ec_month, doc.ec_day)}
                          </div>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-2">
                      <div className="text-[#16202E]">{doc.section_name}</div>
                      <div className="text-[13px] leading-[18px] text-[#5A6677]">
                        {doc.primary_project_name
                          ? `${doc.primary_project_name} (${doc.section_name})`
                          : "General record"}
                      </div>
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge
                        label={doc.confidentiality_level}
                        tone={confidentialityTone(doc.confidentiality_level)}
                      />
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge
                        label={doc.ocr_status || "Pending"}
                        tone={ocrStatusTone(doc.ocr_status)}
                      />
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {activeSampleMode ? (
                        <span className="inline-flex items-center gap-1.5 text-[13px] leading-[18px] font-medium text-[#5A6677]">
                          <Eye className="w-[18px] h-[18px]" />
                          <span>Sample</span>
                        </span>
                      ) : (
                        <Link
                          href={`/documents/${doc.id}`}
                          className="inline-flex items-center gap-1.5 text-[15px] font-medium text-[#1D5FD1] hover:text-[#174DAB]"
                        >
                          <Eye className="w-[18px] h-[18px]" />
                          <span>Open</span>
                        </Link>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="px-4 py-3 bg-[#FFFFFF] border-t border-[#E3E8EF] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[13px] leading-[18px] text-[#5A6677] tabular-nums">
            Page {page} of {totalPages} · {displayedTotal} record(s)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1.5 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] disabled:opacity-50 cursor-pointer"
            >
              <ChevronLeft className="w-[18px] h-[18px]" />
              <span>Previous</span>
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1.5 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] disabled:opacity-50 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
