"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  FileImage,
  FileText,
  FolderPlus,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import {
  ETHIOPIAN_MONTHS_EN,
  ecToGregorianIso,
  ecYearGregorianRange,
  formatEcDisplay,
  gregorianIsoToEc,
  maxDaysInEthiopianMonth,
} from "@/lib/ethiopian-calendar";
import type {
  ConfidentialityLevel,
  DocumentDetail,
  DocumentTypeItem,
  EthiopianYearItem,
  ProjectItem,
  SectionItem,
} from "@/lib/types";

const ALLOWED_EXTENSIONS = [".pdf", ".jpg", ".jpeg", ".png", ".tif", ".tiff"];
const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

function isSupportedScanFile(fileName: string): boolean {
  const lower = fileName.toLowerCase();
  return ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

function cleanCodeToken(value: string | undefined, fallback: string, maxLen: number): string {
  if (!value) return fallback;
  const cleaned = value.trim().replace(/[^A-Za-z0-9]+/g, "").toUpperCase();
  return cleaned.slice(0, maxLen) || fallback;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function UploadDocumentPage() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [years, setYears] = useState<EthiopianYearItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeItem[]>([]);

  const [files, setFiles] = useState<File[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);

  const [title, setTitle] = useState("");
  const [yearId, setYearId] = useState("");
  const [ecMonth, setEcMonth] = useState("");
  const [ecDay, setEcDay] = useState("");
  const [gregorianDate, setGregorianDate] = useState("");
  const [dateEntryCalendar, setDateEntryCalendar] = useState<"EC" | "GC">("EC");
  const [canonicalEdited, setCanonicalEdited] = useState(false);
  const [customCanonicalName, setCustomCanonicalName] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [primaryProjectId, setPrimaryProjectId] = useState("");
  const [extraProjectIds, setExtraProjectIds] = useState<string[]>([]);
  const [docTypeId, setDocTypeId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [confidentiality, setConfidentiality] = useState<ConfidentialityLevel>("Internal");
  const [languageHint, setLanguageHint] = useState<"eng+amh" | "eng" | "amh">("eng+amh");
  const [description, setDescription] = useState("");

  const [loadingRef, setLoadingRef] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<EthiopianYearItem[]>("/ethiopian-years"),
      apiFetch<SectionItem[]>("/sections?active_only=true"),
      apiFetch<ProjectItem[]>("/projects"),
      apiFetch<DocumentTypeItem[]>("/document-types?active_only=true"),
    ])
      .then(([y, s, p, dt]) => {
        setYears(y);
        setSections(s);
        setProjects(p);
        setDocTypes(dt);
        if (y.length > 0) setYearId(y[0].id);
        if (s.length === 1) setSectionId(s[0].id);
        if (dt.length > 0) setDocTypeId(dt[0].id);
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : "Failed to load classification lists.");
      })
      .finally(() => setLoadingRef(false));
  }, []);

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === sectionId) || null,
    [sections, sectionId]
  );

  const sectionProjects = useMemo(
    () => projects.filter((p) => Boolean(sectionId) && p.section_id === sectionId),
    [projects, sectionId]
  );

  const extraEligibleProjects = useMemo(
    () => sectionProjects.filter((p) => p.id !== primaryProjectId),
    [sectionProjects, primaryProjectId]
  );

  const selectedYearObj = useMemo(
    () => years.find((y) => y.id === yearId) || null,
    [years, yearId]
  );

  function syncFromEcFields(nextYearId: string, nextMonth: string, nextDay: string) {
    const yObj = years.find((y) => y.id === nextYearId);
    const m = Number(nextMonth);
    const d = Number(nextDay);
    if (!yObj || !nextMonth || !nextDay || !Number.isInteger(m) || !Number.isInteger(d)) {
      if (!nextMonth || !nextDay) {
        setGregorianDate("");
      }
      return;
    }
    const iso = ecToGregorianIso(yObj.year_ec, m, d);
    if (iso) {
      setGregorianDate(iso);
    }
  }

  function handleEcYearChange(nextYearId: string) {
    setYearId(nextYearId);
    if (dateEntryCalendar === "EC") {
      syncFromEcFields(nextYearId, ecMonth, ecDay);
    }
  }

  function handleEcMonthChange(nextMonth: string) {
    setEcMonth(nextMonth);
    if (!nextMonth) {
      setEcDay("");
      setGregorianDate("");
      return;
    }
    const yEc = selectedYearObj?.year_ec ?? 2001;
    const maxD = maxDaysInEthiopianMonth(yEc, Number(nextMonth));
    const clampedDay = ecDay && Number(ecDay) > maxD ? String(maxD) : ecDay;
    if (clampedDay !== ecDay) setEcDay(clampedDay);
    syncFromEcFields(yearId, nextMonth, clampedDay);
  }

  function handleEcDayChange(nextDay: string) {
    setEcDay(nextDay);
    syncFromEcFields(yearId, ecMonth, nextDay);
  }

  function handleGregorianDateChange(nextIso: string) {
    setGregorianDate(nextIso);
    if (!nextIso) {
      setEcMonth("");
      setEcDay("");
      return;
    }
    const conv = gregorianIsoToEc(nextIso);
    if (conv) {
      setEcMonth(String(conv.month));
      setEcDay(String(conv.day));
      const matchingYear = years.find((y) => y.year_ec === conv.year);
      if (matchingYear) {
        setYearId(matchingYear.id);
      }
    }
  }

  // Short, code-based archive filename matching backend canonical_name
  const canonicalPreview = useMemo(() => {
    const yearObj = years.find((y) => y.id === yearId);
    const secObj = sections.find((s) => s.id === sectionId);
    const projObj = projects.find((p) => p.id === primaryProjectId);
    const dtObj = docTypes.find((dt) => dt.id === docTypeId);

    const yearPart = yearObj ? `${yearObj.year_ec}EC` : "2001EC";
    const secPart = cleanCodeToken(secObj?.code, "SEC", 8);
    const projPart = cleanCodeToken(projObj?.code, "GEN", 8);
    const dtPart = cleanCodeToken(dtObj?.code, "DOC", 10);
    const refPart = cleanCodeToken(referenceNumber, "0001", 16);

    const ext =
      files.length > 0 && files[0].name.includes(".")
        ? `.${files[0].name.split(".").pop()?.toLowerCase()}`
        : ".pdf";

    return `${yearPart}_${secPart}_${projPart}_${dtPart}_${refPart}${ext}`;
  }, [years, sections, projects, docTypes, yearId, sectionId, primaryProjectId, docTypeId, referenceNumber, files]);

  function appendFiles(incoming: FileList | null) {
    if (!incoming || incoming.length === 0) return;
    const next = Array.from(incoming);
    const rejected: string[] = [];
    const valid: File[] = [];

    for (const f of next) {
      if (!isSupportedScanFile(f.name)) {
        rejected.push(`${f.name} (unsupported format)`);
      } else if (f.size === 0) {
        rejected.push(`${f.name} (empty file)`);
      } else if (f.size > MAX_UPLOAD_BYTES) {
        rejected.push(`${f.name} (exceeds 100 MB limit)`);
      } else {
        valid.push(f);
      }
    }

    if (rejected.length > 0) {
      setError(`Skipped invalid file(s): ${rejected.join(", ")}. Allowed: PDF, JPG, PNG, TIFF up to 100 MB.`);
    } else {
      setError(null);
    }

    if (valid.length === 0) return;
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}-${f.size}`));
      const merged = [...prev];
      for (const f of valid) {
        if (!seen.has(`${f.name}-${f.size}`)) {
          merged.push(f);
        }
      }
      return merged;
    });
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function toggleExtraProject(pid: string) {
    setExtraProjectIds((prev) =>
      prev.includes(pid) ? prev.filter((id) => id !== pid) : [...prev, pid]
    );
  }

  function uploadWithProgress(formData: FormData): Promise<DocumentDetail> {
    const apiBase = process.env.NEXT_PUBLIC_API_BASE || "/api/v1";
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${apiBase}/documents`);
      xhr.withCredentials = true;

      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          setUploadProgress(Math.round((event.loaded / event.total) * 100));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as DocumentDetail);
          } catch {
            reject(new Error("Invalid response from upload server."));
          }
        } else {
          let detail = `Upload failed with status ${xhr.status}`;
          try {
            const payload = JSON.parse(xhr.responseText);
            if (typeof payload?.detail === "string") detail = payload.detail;
          } catch {
            // keep default
          }
          reject(new Error(detail));
        }
      };

      xhr.onerror = () => reject(new Error("Network error while uploading document."));
      xhr.ontimeout = () => reject(new Error("Upload timed out. Please try again."));
      xhr.onabort = () => reject(new Error("Upload was cancelled."));
      xhr.send(formData);
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (files.length === 0) {
      setError("Please select at least one PDF, JPG, PNG, or TIFF file.");
      return;
    }
    if (!title.trim()) {
      setError("Please enter a document title.");
      return;
    }
    if (!yearId || !sectionId || !docTypeId) {
      setError("Please select the Ethiopian year, organizational section, and document type.");
      return;
    }

    setSubmitting(true);
    setUploadProgress(0);
    try {
      const formData = new FormData();
      for (const file of files) {
        formData.append("files", file);
      }
      formData.append("title", title.trim());
      formData.append("ethiopian_year_id", yearId);
      formData.append("section_id", sectionId);
      formData.append("document_type_id", docTypeId);
      formData.append("confidentiality_level", confidentiality);
      formData.append("language_hint", languageHint);
      if (primaryProjectId) formData.append("primary_project_id", primaryProjectId);
      for (const pid of extraProjectIds) {
        formData.append("project_ids", pid);
      }
      if (referenceNumber.trim()) formData.append("reference_number", referenceNumber.trim());
      if (description.trim()) formData.append("description", description.trim());
      if (ecMonth) formData.append("ec_month", ecMonth);
      if (ecDay) formData.append("ec_day", ecDay);
      if (gregorianDate) formData.append("gregorian_date", gregorianDate);
      if (canonicalEdited && customCanonicalName.trim()) {
        formData.append("canonical_name", customCanonicalName.trim());
      }

      const created = await uploadWithProgress(formData);
      router.push(`/documents/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload document.");
      setUploadProgress(0);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-4xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[24px] leading-[32px] font-semibold text-[#16202E]">
              Upload &amp; Register Document
            </h1>
            <p className="text-[15px] leading-[24px] text-[#5A6677] mt-1">
              Upload scanned PDFs or images and classify them by Ethiopian year, section, and project.
            </p>
          </div>
          <Link
            href="/documents"
            className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E]"
          >
            <ArrowLeft className="w-[18px] h-[18px] text-[#5A6677]" />
            <span>Back to Archive</span>
          </Link>
        </div>

        {error && (
          <div className="flex items-center gap-3 rounded-[12px] bg-[#FDE8E6] border border-[#F5C2BD] px-4 py-3 text-[15px] text-[#B42318]">
            <AlertCircle className="w-[18px] h-[18px] shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loadingRef ? (
          <div className="cdadms-card text-[15px] text-[#5A6677]">
            Loading classification options...
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="cdadms-card space-y-6">
            {/* Dashed Drop Zone & Selected File List */}
            <div className="space-y-4">
              <div>
                <label
                  htmlFor="upload-files"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-2"
                >
                  Document Files (PDF, JPG/JPEG, PNG, TIFF)
                </label>

                <input
                  id="upload-files"
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.tif,.tiff"
                  onChange={(e) => {
                    appendFiles(e.target.files);
                    e.target.value = "";
                  }}
                  className="sr-only"
                />

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    appendFiles(e.dataTransfer.files);
                  }}
                  className={`rounded-[12px] border-2 border-dashed p-8 text-center ${
                    dragActive
                      ? "border-[#1D5FD1] bg-[#E8F0FD]"
                      : "border-[#E3E8EF] bg-[#F4F6F8]"
                  }`}
                >
                  <div className="max-w-md mx-auto flex flex-col items-center gap-3">
                    <Upload className="w-[18px] h-[18px] text-[#1D5FD1]" />
                    <div className="text-[15px] leading-[24px] font-medium text-[#16202E]">
                      Drag and drop scanned files here, or browse from your computer
                    </div>
                    <p className="text-[13px] leading-[18px] text-[#5A6677]">
                      Supports PDF, JPG/JPEG, PNG, and multi-page TIFF · Multiple files allowed
                    </p>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F8FAFC] text-[15px] font-medium text-[#16202E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer"
                    >
                      <FolderPlus className="w-[18px] h-[18px] text-[#1D5FD1]" />
                      <span>Choose Files</span>
                    </button>
                  </div>
                </div>
              </div>

              {files.length > 0 && (
                <div className="rounded-[12px] border border-[#E3E8EF] bg-[#FFFFFF] divide-y divide-[#E3E8EF]">
                  {files.map((f, idx) => {
                    const isPdf = f.name.toLowerCase().endsWith(".pdf");
                    return (
                      <div
                        key={`${f.name}-${f.size}-${idx}`}
                        className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {isPdf ? (
                            <FileText className="w-[18px] h-[18px] text-[#1D5FD1] shrink-0" />
                          ) : (
                            <FileImage className="w-[18px] h-[18px] text-[#5A6677] shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-[15px] font-medium text-[#16202E] truncate">
                              {f.name}
                            </div>
                            <div className="text-[13px] leading-[18px] text-[#5A6677] tabular-nums">
                              {formatFileSize(f.size)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3">
                          <StatusBadge
                            label={idx === 0 ? "Primary File" : "Attachment"}
                            tone={idx === 0 ? "primary" : "neutral"}
                          />
                          {submitting ? (
                            <div className="w-28">
                              <div className="text-[13px] text-[#1D5FD1] tabular-nums text-right mb-1">
                                {uploadProgress}%
                              </div>
                              <div className="h-1.5 w-full bg-[#E3E8EF] rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-[#1D5FD1]"
                                  style={{ width: `${uploadProgress}%` }}
                                />
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => removeFile(idx)}
                              className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#FDE8E6] hover:text-[#B42318] text-[13px] font-medium text-[#5A6677] cursor-pointer"
                            >
                              <X className="w-[18px] h-[18px]" />
                              <span>Remove</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Metadata Classification Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="doc-title"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Document Title
                </label>
                <input
                  id="doc-title"
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Site Foundation Architectural Drawing"
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                />
              </div>

              <div>
                <label
                  htmlFor="doc-ref"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Reference Number (leave blank if unknown)
                </label>
                <input
                  id="doc-ref"
                  type="text"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="e.g. 001 or ENG-09"
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="doc-section"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Organizational Section (Choose First)
                </label>
                <select
                  id="doc-section"
                  required
                  value={sectionId}
                  onChange={(e) => {
                    setSectionId(e.target.value);
                    setPrimaryProjectId("");
                    setExtraProjectIds([]);
                  }}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                >
                  <option value="">Select organizational section...</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="doc-year"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Ethiopian Calendar Year
                </label>
                <select
                  id="doc-year"
                  required
                  value={yearId}
                  onChange={(e) => handleEcYearChange(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                >
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="doc-type"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Document Type
                </label>
                <select
                  id="doc-type"
                  required
                  value={docTypeId}
                  onChange={(e) => setDocTypeId(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                >
                  {docTypes.map((dt) => (
                    <option key={dt.id} value={dt.id}>
                      {dt.name} ({dt.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="doc-project"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Primary Project (Optional)
                </label>
                <select
                  id="doc-project"
                  disabled={!sectionId}
                  value={primaryProjectId}
                  onChange={(e) => {
                    const nextPrimary = e.target.value;
                    setPrimaryProjectId(nextPrimary);
                    if (nextPrimary) {
                      setExtraProjectIds((prev) => prev.filter((id) => id !== nextPrimary));
                    }
                  }}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] disabled:bg-[#F4F6F8] disabled:text-[#5A6677] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                >
                  <option value="">
                    {sectionId ? "General (GEN)" : "Select a section first..."}
                  </option>
                  {sectionProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code}) — {p.section_name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="doc-conf"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Confidentiality Level
                </label>
                <select
                  id="doc-conf"
                  value={confidentiality}
                  onChange={(e) => setConfidentiality(e.target.value as ConfidentialityLevel)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                >
                  <option value="Public">Public</option>
                  <option value="Internal">Internal</option>
                  <option value="Restricted">Restricted</option>
                  <option value="Highly Confidential">Highly Confidential</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="doc-ocr-lang"
                className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
              >
                Document OCR Language
              </label>
              <select
                id="doc-ocr-lang"
                value={languageHint}
                onChange={(e) => setLanguageHint(e.target.value as "eng+amh" | "eng" | "amh")}
                className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
              >
                <option value="eng+amh">Mixed English + Amharic (eng+amh)</option>
                <option value="eng">English Only (eng) — Best for English tables/reports</option>
                <option value="amh">Amharic Only (amh) — Best for pure Amharic letters</option>
              </select>
            </div>

            <div>
              <div className="text-[13px] leading-[18px] font-medium text-[#16202E] mb-2">
                Additional Projects in {selectedSection?.name || "Selected Section"} (Optional)
              </div>
              {extraEligibleProjects.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {extraEligibleProjects.map((p) => (
                    <label
                      key={p.id}
                      className="inline-flex items-center gap-2 h-[36px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[13px] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={extraProjectIds.includes(p.id)}
                        onChange={() => toggleExtraProject(p.id)}
                      />
                      <span>
                        {p.name} ({p.code}) — {p.section_name}
                      </span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-[#5A6677]">
                  {!sectionId
                    ? "Choose an organizational section above to view its projects."
                    : sectionProjects.length === 0
                      ? `No projects are registered under ${selectedSection?.name || "this section"}.`
                      : "No additional projects in this section beyond the selected primary project."}
                </p>
              )}
            </div>

            {/* Bidirectional Calendar Entry & Converter */}
            <div className="rounded-[8px] border border-[#E3E8EF] bg-[#F4F6F8] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[14px] font-semibold text-[#16202E]">
                  <Calendar className="w-[18px] h-[18px] text-[#1D5FD1]" />
                  <span>Document Date &amp; Calendar Conversion (Optional)</span>
                </div>
                <div className="inline-flex rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] p-0.5">
                  <button
                    type="button"
                    onClick={() => setDateEntryCalendar("EC")}
                    className={`h-[32px] px-3 rounded-[6px] text-[13px] font-medium cursor-pointer ${
                      dateEntryCalendar === "EC"
                        ? "bg-[#1D5FD1] text-[#FFFFFF]"
                        : "text-[#5A6677] hover:text-[#16202E]"
                    }`}
                  >
                    Enter Ethiopian (E.C.)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDateEntryCalendar("GC")}
                    className={`h-[32px] px-3 rounded-[6px] text-[13px] font-medium cursor-pointer ${
                      dateEntryCalendar === "GC"
                        ? "bg-[#1D5FD1] text-[#FFFFFF]"
                        : "text-[#5A6677] hover:text-[#16202E]"
                    }`}
                  >
                    Enter Gregorian (G.C.)
                  </button>
                </div>
              </div>

              {dateEntryCalendar === "EC" ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                  <div>
                    <label
                      htmlFor="ec-month"
                      className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                    >
                      E.C. Month (1–13)
                    </label>
                    <select
                      id="ec-month"
                      value={ecMonth}
                      onChange={(e) => handleEcMonthChange(e.target.value)}
                      className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                    >
                      <option value="">Month unknown</option>
                      {ETHIOPIAN_MONTHS_EN.map((name, idx) => (
                        <option key={name} value={String(idx + 1)}>
                          {idx + 1}. {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="ec-day"
                      className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                    >
                      E.C. Day (1–{ecMonth ? maxDaysInEthiopianMonth(selectedYearObj?.year_ec ?? 2001, Number(ecMonth)) : 30})
                    </label>
                    <input
                      id="ec-day"
                      type="number"
                      min={1}
                      max={ecMonth ? maxDaysInEthiopianMonth(selectedYearObj?.year_ec ?? 2001, Number(ecMonth)) : 30}
                      value={ecDay}
                      onChange={(e) => handleEcDayChange(e.target.value)}
                      placeholder="Day"
                      className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                    />
                  </div>
                  <div className="h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] flex items-center text-[13px] text-[#5A6677]">
                    {gregorianDate ? (
                      <span>
                        <strong className="text-[#16202E]">Gregorian:</strong> {gregorianDate}
                      </span>
                    ) : selectedYearObj ? (
                      <span>
                        <strong className="text-[#16202E]">Year Span:</strong>{" "}
                        {ecYearGregorianRange(selectedYearObj.year_ec)}
                      </span>
                    ) : (
                      <span>Select month &amp; day to convert</span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
                  <div>
                    <label
                      htmlFor="greg-date"
                      className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                    >
                      Gregorian Date (G.C.)
                    </label>
                    <input
                      id="greg-date"
                      type="date"
                      value={gregorianDate}
                      onChange={(e) => handleGregorianDateChange(e.target.value)}
                      className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                    />
                  </div>
                  <div className="h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] flex items-center text-[13px] text-[#5A6677]">
                    {gregorianDate && gregorianIsoToEc(gregorianDate) ? (
                      (() => {
                        const conv = gregorianIsoToEc(gregorianDate)!;
                        return (
                          <span>
                            <strong className="text-[#16202E]">Ethiopian:</strong>{" "}
                            {formatEcDisplay(conv.year, conv.month, conv.day)}
                          </span>
                        );
                      })()
                    ) : (
                      <span>Pick a Gregorian date to convert to E.C.</span>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="doc-desc"
                className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
              >
                Description / Box Notes (Optional)
              </label>
              <textarea
                id="doc-desc"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Physical archive box number, condition, or notes"
                className="w-full p-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
              />
            </div>

            {/* Editable Archive File Name */}
            <div className="p-4 rounded-[8px] bg-[#F4F6F8] border border-[#E3E8EF] space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <label
                    htmlFor="doc-canonical-name"
                    className="block text-[13px] leading-[18px] font-medium text-[#16202E]"
                  >
                    Archive File Name (Editable)
                  </label>
                  <div className="text-[12px] leading-[16px] text-[#5A6677]">
                    Auto format: Year · Section · Project · Type · Ref
                  </div>
                </div>
                {canonicalEdited && (
                  <button
                    type="button"
                    onClick={() => {
                      setCanonicalEdited(false);
                      setCustomCanonicalName("");
                    }}
                    className="inline-flex items-center gap-1.5 h-[32px] px-2.5 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[12px] font-medium text-[#16202E] cursor-pointer"
                  >
                    <RotateCcw className="w-[14px] h-[14px] text-[#5A6677]" />
                    <span>Reset to Auto</span>
                  </button>
                )}
              </div>
              <input
                id="doc-canonical-name"
                type="text"
                value={canonicalEdited ? customCanonicalName : canonicalPreview}
                onChange={(e) => {
                  setCanonicalEdited(true);
                  setCustomCanonicalName(e.target.value);
                }}
                className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] font-mono text-[14px] font-medium text-[#1D5FD1] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 h-[40px] px-5 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] disabled:opacity-60 text-[#FFFFFF] text-[15px] font-medium cursor-pointer"
              >
                <Upload className="w-[18px] h-[18px]" />
                <span>{submitting ? `Uploading (${uploadProgress}%)...` : "Upload & Register Document"}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </AppShell>
  );
}
