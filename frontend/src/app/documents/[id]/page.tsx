"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertTriangle, Calendar, Flag, RotateCcw, Trash2 } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { OcrReviewPanel } from "@/components/OcrReviewPanel";
import { PdfViewer } from "@/components/PdfViewer";
import {
  StatusBadge,
  confidentialityTone,
} from "@/components/StatusBadge";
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

export default function DocumentDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const docId = params.id;

  const [doc, setDoc] = useState<DocumentDetail | null>(null);
  const [selectedFileId, setSelectedFileId] = useState<string>("");
  const [imagePage, setImagePage] = useState(1);

  const [editing, setEditing] = useState(false);
  const [calendarView, setCalendarView] = useState<"EC" | "GC">("EC");
  const [editCanonicalName, setEditCanonicalName] = useState("");
  const [canonicalResetToAuto, setCanonicalResetToAuto] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editRef, setEditRef] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editYearId, setEditYearId] = useState("");
  const [editEcMonth, setEditEcMonth] = useState("");
  const [editEcDay, setEditEcDay] = useState("");
  const [editGregDate, setEditGregDate] = useState("");
  const [dateEntryCalendar, setDateEntryCalendar] = useState<"EC" | "GC">("EC");
  const [editSectionId, setEditSectionId] = useState("");
  const [editPrimaryProjectId, setEditPrimaryProjectId] = useState("");
  const [editDocTypeId, setEditDocTypeId] = useState("");
  const [editConf, setEditConf] = useState<ConfidentialityLevel>("Internal");

  const [years, setYears] = useState<EthiopianYearItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [flagFormOpen, setFlagFormOpen] = useState(false);
  const [flagReason, setFlagReason] = useState("");
  const [deactivateFormOpen, setDeactivateFormOpen] = useState(false);
  const [deactivateReason, setDeactivateReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const loadDocument = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await apiFetch<DocumentDetail>(`/documents/${docId}`);
      setDoc(detail);
      if (detail.files.length > 0) {
        setSelectedFileId((prev) => prev || detail.files[0].id);
      }
      setEditCanonicalName(detail.canonical_name);
      setCanonicalResetToAuto(false);
      setEditTitle(detail.title);
      setEditRef(detail.reference_number || "");
      setEditDesc(detail.description || "");
      setEditYearId(detail.ethiopian_year_id);
      setEditEcMonth(detail.ec_month ? String(detail.ec_month) : "");
      setEditEcDay(detail.ec_day ? String(detail.ec_day) : "");
      setEditGregDate(detail.gregorian_date || "");
      setEditSectionId(detail.section_id);
      setEditPrimaryProjectId(detail.primary_project_id || "");
      setEditDocTypeId(detail.document_type_id);
      setEditConf(detail.confidentiality_level);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load document.");
    } finally {
      setLoading(false);
    }
  }, [docId]);

  useEffect(() => {
    loadDocument();
  }, [loadDocument]);

  useEffect(() => {
    if (!editing) return;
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
      })
      .catch(() => {
        // non-fatal
      });
  }, [editing]);

  const editSectionProjects = useMemo(
    () => projects.filter((p) => p.section_id === editSectionId),
    [projects, editSectionId]
  );

  const editYearObj = useMemo(
    () => years.find((y) => y.id === editYearId) || null,
    [years, editYearId]
  );

  function syncEditFromEc(nextYearId: string, nextMonth: string, nextDay: string) {
    const yObj = years.find((y) => y.id === nextYearId);
    const yEc = yObj?.year_ec ?? doc?.ec_year;
    const m = Number(nextMonth);
    const d = Number(nextDay);
    if (!yEc || !nextMonth || !nextDay || !Number.isInteger(m) || !Number.isInteger(d)) {
      if (!nextMonth || !nextDay) setEditGregDate("");
      return;
    }
    const iso = ecToGregorianIso(yEc, m, d);
    if (iso) setEditGregDate(iso);
  }

  function handleEditGregChange(nextIso: string) {
    setEditGregDate(nextIso);
    if (!nextIso) {
      setEditEcMonth("");
      setEditEcDay("");
      return;
    }
    const conv = gregorianIsoToEc(nextIso);
    if (conv) {
      setEditEcMonth(String(conv.month));
      setEditEcDay(String(conv.day));
      const matched = years.find((y) => y.year_ec === conv.year);
      if (matched) setEditYearId(matched.id);
    }
  }

  async function handleSaveMetadata(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    try {
      const sameSectionProjectIds = new Set(editSectionProjects.map((p) => p.id));
      const preservedExtra = (doc?.projects || [])
        .map((p) => p.id)
        .filter((pid) => sameSectionProjectIds.has(pid) && pid !== editPrimaryProjectId);
      const nextProjectIds = editPrimaryProjectId
        ? [editPrimaryProjectId, ...preservedExtra]
        : preservedExtra;

      const updated = await apiFetch<DocumentDetail>(`/documents/${docId}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editTitle,
          canonical_name: canonicalResetToAuto ? null : (editCanonicalName.trim() || null),
          reference_number: editRef || null,
          description: editDesc || null,
          ethiopian_year_id: editYearId,
          ec_month: editEcMonth ? Number(editEcMonth) : null,
          ec_day: editEcDay ? Number(editEcDay) : null,
          gregorian_date: editGregDate || null,
          section_id: editSectionId,
          primary_project_id: editPrimaryProjectId || null,
          project_ids: nextProjectIds,
          document_type_id: editDocTypeId,
          confidentiality_level: editConf,
        }),
      });
      setDoc(updated);
      setEditCanonicalName(updated.canonical_name);
      setCanonicalResetToAuto(false);
      setEditing(false);
      setMessage("Document metadata updated.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update metadata.");
    }
  }

  async function handleFlagMistaken(e: React.FormEvent) {
    e.preventDefault();
    if (!flagReason.trim()) {
      setError("Please enter a reason why this upload was mistaken.");
      return;
    }
    setActionBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await apiFetch<DocumentDetail>(`/documents/${docId}/flag-mistaken`, {
        method: "POST",
        body: JSON.stringify({ reason: flagReason.trim() }),
      });
      setDoc(updated);
      setFlagFormOpen(false);
      setFlagReason("");
      setMessage("Document flagged as mistaken for Section Manager review.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not flag document.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleClearMistakenFlag() {
    setActionBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await apiFetch<DocumentDetail>(`/documents/${docId}/clear-mistaken-flag`, {
        method: "POST",
      });
      setDoc(updated);
      setMessage("Mistaken upload flag cleared.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not clear flag.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleDeactivate(e: React.FormEvent) {
    e.preventDefault();
    setActionBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await apiFetch<DocumentDetail>(`/documents/${docId}/deactivate`, {
        method: "POST",
        body: JSON.stringify({ reason: deactivateReason.trim() || null }),
      });
      setDoc(updated);
      setDeactivateFormOpen(false);
      setDeactivateReason("");
      setMessage("Document deactivated. Only Section Managers can inspect or restore it.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not deactivate document.");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRestore() {
    setActionBusy(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await apiFetch<DocumentDetail>(`/documents/${docId}/restore`, {
        method: "POST",
      });
      setDoc(updated);
      setMessage("Document restored to active archive.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not restore document.");
    } finally {
      setActionBusy(false);
    }
  }

  const activeFile = doc?.files.find((f) => f.id === selectedFileId) || doc?.files[0] || null;
  const previewUrl =
    doc && activeFile
      ? `/api/v1/documents/${doc.id}/files/${activeFile.id}/preview?page=${imagePage}`
      : "";
  const downloadUrl =
    doc && activeFile
      ? `/api/v1/documents/${doc.id}/files/${activeFile.id}/download`
      : "";

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Link href="/documents" className="text-sm font-medium text-[#1F5AA6] hover:underline">
              ← Back to Documents
            </Link>
            <h1 className="text-[24px] font-semibold text-[#1B2430] mt-1">
              {doc ? doc.title : "Document Viewer"}
            </h1>
            {doc && (
              <p className="text-sm text-[#5B6675] font-mono mt-0.5">
                {doc.document_uid} · {doc.canonical_name}
              </p>
            )}
          </div>

          {doc && activeFile && doc.capabilities.can_download && (
            <a
              href={downloadUrl}
              className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium"
            >
              Download Original File
            </a>
          )}
        </div>

        {error && (
          <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
            {error}
          </div>
        )}
        {message && (
          <div className="rounded-[6px] bg-[#ECF7F0] border border-[#BBE2CB] px-4 py-3 text-sm text-[#1E7A46]">
            {message}
          </div>
        )}
        {doc && !doc.is_active && (
          <div className="rounded-[8px] bg-[#FDE8E6] border border-[#F5C2BD] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-[#B42318]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-[18px] h-[18px] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">This document record is deactivated</div>
                <div className="text-[13px] mt-0.5">
                  {doc.deactivated_by_name ? `Deactivated by ${doc.deactivated_by_name}` : "Deactivated"}
                  {doc.deactivation_reason ? ` · Reason: ${doc.deactivation_reason}` : ""}
                </div>
              </div>
            </div>
            {doc.capabilities.can_deactivate && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleRestore}
                className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] bg-[#FFFFFF] border border-[#F5C2BD] text-[#16202E] hover:bg-[#F4F6F8] text-sm font-medium cursor-pointer disabled:opacity-60"
              >
                <RotateCcw className="w-[16px] h-[16px]" />
                <span>Restore Document</span>
              </button>
            )}
          </div>
        )}
        {doc && doc.is_active && doc.is_flagged_mistaken && (
          <div className="rounded-[8px] bg-[#FDF1DC] border border-[#F3D7A5] px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm text-[#8A5300]">
            <div className="flex items-start gap-2.5">
              <Flag className="w-[18px] h-[18px] shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Flagged as Mistaken Upload</div>
                <div className="text-[13px] mt-0.5">
                  {doc.flagged_by_name ? `Flagged by ${doc.flagged_by_name}: ` : ""}
                  {doc.mistaken_reason || "Marked for Section Manager review."}
                </div>
              </div>
            </div>
            <span className="text-[12px] font-medium">
              Awaiting Section Manager decision
            </span>
          </div>
        )}

        {loading ? (
          <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-8 text-center text-sm text-[#5B6675]">
            Loading document record...
          </div>
        ) : !doc ? null : (
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            {/* Left / Main Document Viewer */}
            <div className="xl:col-span-8 bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4">
              {doc.files.length > 1 && (
                <div>
                  <label htmlFor="file-selector" className="block text-sm font-medium text-[#1B2430] mb-1">
                    Attached File
                  </label>
                  <select
                    id="file-selector"
                    value={activeFile?.id || ""}
                    onChange={(e) => {
                      setSelectedFileId(e.target.value);
                      setImagePage(1);
                    }}
                    className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                  >
                    {doc.files.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.original_filename} ({f.mime_type}, {(f.file_size_bytes / 1024).toFixed(1)} KB)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {!activeFile ? (
                <div className="p-8 text-center text-sm text-[#5B6675]">
                  No files attached to this document record.
                </div>
              ) : activeFile.mime_type === "application/pdf" ? (
                <PdfViewer url={previewUrl} />
              ) : (
                <div className="space-y-3">
                  {activeFile.mime_type === "image/tiff" && (activeFile.page_count || 1) > 1 && (
                    <div className="flex items-center gap-3 px-3 py-2 bg-[#F7F8FA] border border-[#D9DEE5] rounded-[6px]">
                      <button
                        type="button"
                        disabled={imagePage <= 1}
                        onClick={() => setImagePage((p) => Math.max(1, p - 1))}
                        className="px-3 py-1 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] text-sm cursor-pointer disabled:opacity-50"
                      >
                        Previous Page
                      </button>
                      <span className="text-sm text-[#1B2430]">
                        Page {imagePage} of {activeFile.page_count}
                      </span>
                      <button
                        type="button"
                        disabled={imagePage >= (activeFile.page_count || 1)}
                        onClick={() => setImagePage((p) => p + 1)}
                        className="px-3 py-1 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] text-sm cursor-pointer disabled:opacity-50"
                      >
                        Next Page
                      </button>
                    </div>
                  )}
                  <div className="border border-[#D9DEE5] rounded-[6px] bg-[#ECEFF4] p-4 flex justify-center overflow-auto max-h-[75vh]">
                    <img
                      src={previewUrl}
                      alt={doc.title}
                      className="max-w-full h-auto bg-[#FFFFFF] border border-[#D9DEE5]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Right Metadata & OCR Summary Panel */}
            <div className="xl:col-span-4 space-y-5">
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-[#1B2430]">Document Metadata</h2>
                  <div className="flex items-center gap-2">
                    {!editing && (
                      <div className="inline-flex rounded-[6px] border border-[#D9DEE5] bg-[#F4F6F8] p-0.5 text-[12px]">
                        <button
                          type="button"
                          onClick={() => setCalendarView("EC")}
                          className={`px-2 py-0.5 rounded-[4px] font-medium cursor-pointer ${
                            calendarView === "EC"
                              ? "bg-[#FFFFFF] text-[#1D5FD1]"
                              : "text-[#5A6677]"
                          }`}
                        >
                          E.C. First
                        </button>
                        <button
                          type="button"
                          onClick={() => setCalendarView("GC")}
                          className={`px-2 py-0.5 rounded-[4px] font-medium cursor-pointer ${
                            calendarView === "GC"
                              ? "bg-[#FFFFFF] text-[#1D5FD1]"
                              : "text-[#5A6677]"
                          }`}
                        >
                          G.C. First
                        </button>
                      </div>
                    )}
                    {doc.capabilities.can_edit_metadata && (
                      <button
                        type="button"
                        onClick={() => setEditing(!editing)}
                        className="text-sm font-medium text-[#1F5AA6] hover:underline cursor-pointer"
                      >
                        {editing ? "Cancel" : "Edit Metadata"}
                      </button>
                    )}
                  </div>
                </div>

                {editing ? (
                  <form onSubmit={handleSaveMetadata} className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label htmlFor="edit-canonical" className="block text-sm font-medium text-[#1B2430]">
                          Archive File Name
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setCanonicalResetToAuto(true);
                            setEditCanonicalName("(Auto-generated on save)");
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1D5FD1] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-[13px] h-[13px]" />
                          <span>Reset to Auto</span>
                        </button>
                      </div>
                      <input
                        id="edit-canonical"
                        type="text"
                        value={editCanonicalName}
                        onChange={(e) => {
                          setCanonicalResetToAuto(false);
                          setEditCanonicalName(e.target.value);
                        }}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] font-mono text-sm text-[#1D5FD1]"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-title" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Title
                      </label>
                      <input
                        id="edit-title"
                        type="text"
                        required
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-ref" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Reference Number
                      </label>
                      <input
                        id="edit-ref"
                        type="text"
                        value={editRef}
                        onChange={(e) => setEditRef(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base"
                      />
                    </div>

                    <div className="rounded-[6px] border border-[#D9DEE5] bg-[#F4F6F8] p-3 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16202E]">
                          <Calendar className="w-[15px] h-[15px] text-[#1D5FD1]" />
                          <span>Date Entry Calendar</span>
                        </span>
                        <div className="inline-flex rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] p-0.5 text-xs">
                          <button
                            type="button"
                            onClick={() => setDateEntryCalendar("EC")}
                            className={`px-2 py-0.5 rounded-[4px] font-medium cursor-pointer ${
                              dateEntryCalendar === "EC"
                                ? "bg-[#1D5FD1] text-[#FFFFFF]"
                                : "text-[#5A6677]"
                            }`}
                          >
                            E.C.
                          </button>
                          <button
                            type="button"
                            onClick={() => setDateEntryCalendar("GC")}
                            className={`px-2 py-0.5 rounded-[4px] font-medium cursor-pointer ${
                              dateEntryCalendar === "GC"
                                ? "bg-[#1D5FD1] text-[#FFFFFF]"
                                : "text-[#5A6677]"
                            }`}
                          >
                            G.C.
                          </button>
                        </div>
                      </div>

                      {dateEntryCalendar === "EC" ? (
                        <div className="space-y-2">
                          <div>
                            <label htmlFor="edit-year" className="block text-xs font-medium text-[#1B2430] mb-1">
                              Ethiopian Year
                            </label>
                            <select
                              id="edit-year"
                              value={editYearId}
                              onChange={(e) => {
                                setEditYearId(e.target.value);
                                syncEditFromEc(e.target.value, editEcMonth, editEcDay);
                              }}
                              className="w-full px-3 py-1.5 border border-[#D9DEE5] rounded-[6px] text-sm bg-[#FFFFFF]"
                            >
                              {years.map((y) => (
                                <option key={y.id} value={y.id}>
                                  {y.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label htmlFor="edit-ec-month" className="block text-xs font-medium text-[#1B2430] mb-1">
                                E.C. Month
                              </label>
                              <select
                                id="edit-ec-month"
                                value={editEcMonth}
                                onChange={(e) => {
                                  const nextM = e.target.value;
                                  setEditEcMonth(nextM);
                                  if (!nextM) {
                                    setEditEcDay("");
                                    setEditGregDate("");
                                    return;
                                  }
                                  syncEditFromEc(editYearId, nextM, editEcDay);
                                }}
                                className="w-full px-2 py-1.5 border border-[#D9DEE5] rounded-[6px] text-sm bg-[#FFFFFF]"
                              >
                                <option value="">Unknown</option>
                                {ETHIOPIAN_MONTHS_EN.map((name, idx) => (
                                  <option key={name} value={String(idx + 1)}>
                                    {idx + 1}. {name}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <label htmlFor="edit-ec-day" className="block text-xs font-medium text-[#1B2430] mb-1">
                                E.C. Day
                              </label>
                              <input
                                id="edit-ec-day"
                                type="number"
                                min={1}
                                max={
                                  editEcMonth
                                    ? maxDaysInEthiopianMonth(
                                        editYearObj?.year_ec ?? doc.ec_year,
                                        Number(editEcMonth)
                                      )
                                    : 30
                                }
                                value={editEcDay}
                                onChange={(e) => {
                                  setEditEcDay(e.target.value);
                                  syncEditFromEc(editYearId, editEcMonth, e.target.value);
                                }}
                                className="w-full px-2 py-1.5 border border-[#D9DEE5] rounded-[6px] text-sm bg-[#FFFFFF]"
                              />
                            </div>
                          </div>
                          {editGregDate && (
                            <div className="text-xs text-[#5A6677]">
                              Gregorian equivalent: <strong className="text-[#16202E]">{editGregDate}</strong>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <div>
                            <label htmlFor="edit-greg-date" className="block text-xs font-medium text-[#1B2430] mb-1">
                              Gregorian Date (G.C.)
                            </label>
                            <input
                              id="edit-greg-date"
                              type="date"
                              value={editGregDate}
                              onChange={(e) => handleEditGregChange(e.target.value)}
                              className="w-full px-3 py-1.5 border border-[#D9DEE5] rounded-[6px] text-sm bg-[#FFFFFF]"
                            />
                          </div>
                          {editGregDate && gregorianIsoToEc(editGregDate) && (
                            <div className="text-xs text-[#5A6677]">
                              Ethiopian equivalent:{" "}
                              <strong className="text-[#16202E]">
                                {(() => {
                                  const conv = gregorianIsoToEc(editGregDate)!;
                                  return formatEcDisplay(conv.year, conv.month, conv.day);
                                })()}
                              </strong>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div>
                      <label htmlFor="edit-sec" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Section
                      </label>
                      <select
                        id="edit-sec"
                        value={editSectionId}
                        onChange={(e) => {
                          setEditSectionId(e.target.value);
                          setEditPrimaryProjectId("");
                        }}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                      >
                        {sections.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-proj" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Project (Strictly Under Section)
                      </label>
                      <select
                        id="edit-proj"
                        value={editPrimaryProjectId}
                        onChange={(e) => setEditPrimaryProjectId(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                      >
                        <option value="">General (GEN)</option>
                        {editSectionProjects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.code}) — {p.section_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-dt" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Document Type
                      </label>
                      <select
                        id="edit-dt"
                        value={editDocTypeId}
                        onChange={(e) => setEditDocTypeId(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                      >
                        {docTypes.map((dt) => (
                          <option key={dt.id} value={dt.id}>
                            {dt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-conf" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Confidentiality
                      </label>
                      <select
                        id="edit-conf"
                        value={editConf}
                        onChange={(e) => setEditConf(e.target.value as ConfidentialityLevel)}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                      >
                        <option value="Public">Public</option>
                        <option value="Internal">Internal</option>
                        <option value="Restricted">Restricted</option>
                        <option value="Highly Confidential">Highly Confidential</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-desc" className="block text-sm font-medium text-[#1B2430] mb-1">
                        Description
                      </label>
                      <textarea
                        id="edit-desc"
                        rows={2}
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium cursor-pointer"
                    >
                      Save Metadata Changes
                    </button>
                  </form>
                ) : (
                  <dl className="space-y-2.5 text-sm">
                    {calendarView === "EC" ? (
                      <>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#5B6675]">Ethiopian Date</dt>
                          <dd className="font-medium text-[#1B2430] text-right">
                            {formatEcDisplay(doc.ec_year, doc.ec_month, doc.ec_day)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#5B6675]">Gregorian Date</dt>
                          <dd className="text-[#1B2430] text-right">
                            {doc.gregorian_date || `${ecYearGregorianRange(doc.ec_year)} (year span)`}
                          </dd>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#5B6675]">Gregorian Date</dt>
                          <dd className="font-medium text-[#1B2430] text-right">
                            {doc.gregorian_date || `${ecYearGregorianRange(doc.ec_year)} (year span)`}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[#5B6675]">Ethiopian Date</dt>
                          <dd className="text-[#1B2430] text-right">
                            {formatEcDisplay(doc.ec_year, doc.ec_month, doc.ec_day)}
                          </dd>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6675]">Section</dt>
                      <dd className="font-medium text-[#1B2430]">{doc.section_name}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6675]">Document Type</dt>
                      <dd className="text-[#1B2430]">{doc.document_type_name}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6675]">Reference No.</dt>
                      <dd className="font-mono text-[#1B2430]">{doc.reference_number || "—"}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6675]">Projects</dt>
                      <dd className="text-right text-[#1B2430]">
                        {doc.projects.length > 0
                          ? doc.projects
                              .map((p) => `${p.name} (${p.code}) — ${p.section_name}`)
                              .join(", ")
                          : "—"}
                      </dd>
                    </div>
                    <div className="flex justify-between items-center gap-2 pt-1">
                      <dt className="text-[#5B6675]">Confidentiality</dt>
                      <dd>
                        <StatusBadge
                          label={doc.confidentiality_level}
                          tone={confidentialityTone(doc.confidentiality_level)}
                        />
                      </dd>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <dt className="text-[#5B6675]">Digitization</dt>
                      <dd>
                        <StatusBadge label={doc.digitization_status} tone="primary" />
                      </dd>
                    </div>
                    {doc.description && (
                      <div className="pt-2 border-t border-[#D9DEE5]">
                        <dt className="text-[#5B6675] mb-1">Notes</dt>
                        <dd className="text-[#1B2430]">{doc.description}</dd>
                      </div>
                    )}
                  </dl>
                )}

                {(doc.capabilities.can_flag_mistaken || doc.capabilities.can_deactivate) && (
                  <div className="pt-3 border-t border-[#D9DEE5] space-y-2.5">
                    {doc.is_active && doc.capabilities.can_flag_mistaken && !doc.is_flagged_mistaken && (
                      flagFormOpen ? (
                        <form onSubmit={handleFlagMistaken} className="space-y-2 p-3 rounded-[8px] bg-[#FDF1DC] border border-[#F3D7A5]">
                          <label htmlFor="flag-reason" className="block text-xs font-semibold text-[#8A5300]">
                            Reason for Mistaken Upload Flag
                          </label>
                          <input
                            id="flag-reason"
                            type="text"
                            required
                            minLength={3}
                            value={flagReason}
                            onChange={(e) => setFlagReason(e.target.value)}
                            placeholder="e.g. Duplicate scan or wrong PDF attached"
                            className="w-full h-[38px] px-2.5 rounded-[6px] border border-[#E3E8EF] bg-[#FFFFFF] text-sm text-[#16202E]"
                          />
                          <div className="flex gap-2">
                            <button
                              type="submit"
                              disabled={actionBusy}
                              className="flex-1 h-[36px] px-3 rounded-[6px] bg-[#8A5300] text-[#FFFFFF] text-xs font-medium cursor-pointer disabled:opacity-60"
                            >
                              Submit Flag
                            </button>
                            <button
                              type="button"
                              onClick={() => setFlagFormOpen(false)}
                              className="h-[36px] px-3 rounded-[6px] border border-[#E3E8EF] bg-[#FFFFFF] text-xs font-medium text-[#16202E] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setFlagFormOpen(true)}
                          className="w-full inline-flex items-center justify-center gap-2 h-[40px] px-3 rounded-[8px] border border-[#F3D7A5] bg-[#FDF1DC] text-sm font-medium text-[#8A5300] hover:bg-[#FCE8C3] cursor-pointer"
                        >
                          <Flag className="w-[18px] h-[18px]" />
                          <span>Flag as Mistaken</span>
                        </button>
                      )
                    )}

                    {doc.is_active && doc.is_flagged_mistaken && (doc.capabilities.can_flag_mistaken || doc.capabilities.can_deactivate) && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleClearMistakenFlag}
                        className="w-full inline-flex items-center justify-center gap-2 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-sm font-medium text-[#16202E] cursor-pointer disabled:opacity-60"
                      >
                        <RotateCcw className="w-[18px] h-[18px]" />
                        <span>Clear Mistaken Flag</span>
                      </button>
                    )}

                    {doc.capabilities.can_deactivate && (
                      doc.is_active ? (
                        deactivateFormOpen ? (
                          <form onSubmit={handleDeactivate} className="space-y-2 p-3 rounded-[8px] bg-[#FDE8E6] border border-[#F5C2BD]">
                            <label htmlFor="deactivate-reason" className="block text-xs font-semibold text-[#B42318]">
                              Confirm Deactivation (Reason Optional)
                            </label>
                            <input
                              id="deactivate-reason"
                              type="text"
                              value={deactivateReason}
                              onChange={(e) => setDeactivateReason(e.target.value)}
                              placeholder={doc.mistaken_reason || "e.g. Confirmed duplicate record"}
                              className="w-full h-[38px] px-2.5 rounded-[6px] border border-[#E3E8EF] bg-[#FFFFFF] text-sm text-[#16202E]"
                            />
                            <div className="flex gap-2">
                              <button
                                type="submit"
                                disabled={actionBusy}
                                className="flex-1 h-[36px] px-3 rounded-[6px] bg-[#B42318] text-[#FFFFFF] text-xs font-medium cursor-pointer disabled:opacity-60"
                              >
                                Confirm Deactivate
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeactivateFormOpen(false)}
                                className="h-[36px] px-3 rounded-[6px] border border-[#E3E8EF] bg-[#FFFFFF] text-xs font-medium text-[#16202E] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDeactivateFormOpen(true)}
                            className="w-full inline-flex items-center justify-center gap-2 h-[40px] px-3 rounded-[8px] border border-[#F5C2BD] bg-[#FDE8E6] text-sm font-medium text-[#B42318] cursor-pointer"
                          >
                            <Trash2 className="w-[18px] h-[18px]" />
                            <span>Deactivate Document Record</span>
                          </button>
                        )
                      ) : (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleRestore}
                          className="w-full inline-flex items-center justify-center gap-2 h-[40px] px-3 rounded-[8px] bg-[#146C43] hover:bg-[#0F5735] text-[#FFFFFF] text-sm font-medium cursor-pointer disabled:opacity-60"
                        >
                          <RotateCcw className="w-[18px] h-[18px]" />
                          <span>Restore Document Record</span>
                        </button>
                      )
                    )}
                  </div>
                )}
              </div>

              <OcrReviewPanel
                doc={doc}
                ocrResultId={activeFile?.ocr_result_id ?? doc.ocr_result_id}
                ocrStatus={activeFile?.ocr_status ?? doc.ocr_status}
                onUpdated={loadDocument}
              />

              {activeFile && (
                <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-2 text-sm">
                  <h2 className="text-base font-semibold text-[#1B2430]">Preserved File Integrity</h2>
                  <div className="text-[#5B6675]">
                    Original Filename:{" "}
                    <span className="text-[#1B2430] font-medium">{activeFile.original_filename}</span>
                  </div>
                  <div className="text-[#5B6675]">
                    Pages: <span className="text-[#1B2430]">{activeFile.page_count ?? 1}</span> · Size:{" "}
                    <span className="text-[#1B2430]">{(activeFile.file_size_bytes / 1024).toFixed(1)} KB</span>
                  </div>
                  <div className="text-[#5B6675] break-all font-mono text-xs">
                    SHA-256: {activeFile.sha256_checksum}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
