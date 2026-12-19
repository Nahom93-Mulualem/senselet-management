"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Calendar, CalendarCheck, CheckCircle2, FileText } from "lucide-react";
import { BouncingDots } from "@/components/BouncingDots";
import { StatusBadge, ocrStatusTone } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  formatEcDisplay,
  gregorianIsoToEc,
  ecToGregorianIso,
} from "@/lib/ethiopian-calendar";
import type {
  DetectedDate,
  DocumentDetail,
  OCRResultDetail,
  OCRStatus,
} from "@/lib/types";

interface OcrReviewPanelProps {
  doc: DocumentDetail;
  ocrResultId?: string | null;
  ocrStatus?: OCRStatus | null;
  onUpdated: () => Promise<void>;
}

const LANGUAGE_LABELS: Record<"eng+amh" | "eng" | "amh", string> = {
  "eng+amh": "Mixed (English + Amharic)",
  eng: "English Only",
  amh: "Amharic Only",
};

const SOURCE_LABELS: Record<string, string> = {
  embedded_pdf: "Embedded PDF Text (PyMuPDF)",
  tesseract: "Tesseract OCR",
  mixed: "Mixed PDF + OCR",
};

export function OcrReviewPanel({
  doc,
  ocrResultId,
  ocrStatus,
  onUpdated,
}: OcrReviewPanelProps) {
  const { hasPermission } = useAuth();
  const canRunOcr = hasPermission("ocr.run");
  const canVerifyOcr = doc.capabilities.can_verify_ocr;

  const activeOcrResultId = ocrResultId ?? doc.ocr_result_id;

  const [detail, setDetail] = useState<OCRResultDetail | null>(null);
  const [editedText, setEditedText] = useState(doc.ocr_text || "");
  const [languageHint, setLanguageHint] = useState<"eng+amh" | "eng" | "amh">("eng+amh");
  const [reviewNote, setReviewNote] = useState("");
  const [needsReviewFlag, setNeedsReviewFlag] = useState(doc.needs_manual_review);
  const isDirtyRef = useRef(false);
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const [activePage, setActivePage] = useState(1);
  const [confirmVerifyOpen, setConfirmVerifyOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    isDirtyRef.current = false;
    setDetail(null);
    setError(null);
    setNotice(null);
  }, [activeOcrResultId]);

  const loadOcrDetail = useCallback(async () => {
    if (!activeOcrResultId) return;
    try {
      const res = await apiFetch<OCRResultDetail>(`/ocr/results/${activeOcrResultId}`);
      setDetail(res);
      if (!isDirtyRef.current) {
        setEditedText(res.extracted_text_corrected || res.extracted_text_raw || "");
      }
      setNeedsReviewFlag(res.needs_manual_review);
      if (res.language_hint === "eng" || res.language_hint === "amh" || res.language_hint === "eng+amh") {
        setLanguageHint(res.language_hint);
      }
    } catch {
      // Fall back to summary fields already on DocumentDetail
    }
  }, [activeOcrResultId]);

  useEffect(() => {
    loadOcrDetail();
  }, [loadOcrDetail]);

  const activeStatus = detail?.status || ocrStatus || doc.ocr_status || "Pending";

  useEffect(() => {
    if (!activeOcrResultId) return;
    if (activeStatus !== "Pending" && activeStatus !== "Processing") return;

    const timer = setInterval(() => {
      loadOcrDetail();
    }, 3000);
    return () => clearInterval(timer);
  }, [activeOcrResultId, activeStatus, loadOcrDetail]);

  async function handleRunOcr(flagManualReview: boolean) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/ocr/documents/${doc.id}/run`, {
        method: "POST",
        body: JSON.stringify({
          language_hint: languageHint,
          flag_manual_review: flagManualReview,
          run_immediately: false,
        }),
      });
      setNotice(
        flagManualReview
          ? "Document flagged for manual review."
          : "OCR started in the background. Status will update automatically."
      );
      await onUpdated();
      await loadOcrDetail();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "OCR operation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveReview(markVerified: boolean) {
    if (!activeOcrResultId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await apiFetch<OCRResultDetail>(
        `/ocr/results/${activeOcrResultId}/review`,
        {
          method: "PUT",
          body: JSON.stringify({
            corrected_text: editedText,
            review_note: reviewNote.trim() || null,
            mark_verified: markVerified,
            needs_manual_review: markVerified ? false : needsReviewFlag,
          }),
        }
      );
      isDirtyRef.current = false;
      setConfirmVerifyOpen(false);
      setDetail(updated);
      setReviewNote("");
      setNotice(
        markVerified
          ? "OCR text verified and locked in audit trail."
          : updated.status === "Requires Review" && doc.digitization_status === "Verified"
            ? "Draft saved. Verification reopened (Requires Review) because text was modified."
            : "OCR correction draft saved."
      );
      await onUpdated();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save OCR review.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApplyDetectedDate(
    candidate: DetectedDate,
    targetCalendar: "EC" | "GC"
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload =
        targetCalendar === "EC"
          ? {
              calendar: "EC",
              ec_year: candidate.ec_year,
              ec_month: candidate.ec_month,
              ec_day: candidate.ec_day,
            }
          : {
              calendar: "GC",
              gregorian_date: candidate.gregorian_date,
            };

      const updatedDoc = await apiFetch<DocumentDetail>(
        `/documents/${doc.id}/apply-date`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        }
      );
      const ecText = formatEcDisplay(
        updatedDoc.ec_year,
        updatedDoc.ec_month,
        updatedDoc.ec_day
      );
      const gcText = updatedDoc.gregorian_date || "—";
      setNotice(`Document date updated: ${ecText} (${gcText} G.C.).`);
      await onUpdated();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to apply detected date."
      );
    } finally {
      setBusy(false);
    }
  }

  const detectedDates = detail?.detected_dates ?? [];
  const canEditDocumentDate = doc.capabilities?.can_edit_metadata ?? false;

  const savedText = detail
    ? (detail.extracted_text_corrected ?? detail.extracted_text_raw ?? "")
    : (doc.ocr_text ?? "");
  const hasUnsavedChanges = editedText !== savedText;

  const pageOffsets = useMemo(() => {
    const matches: { page: number; index: number }[] = [];
    const regex = /^---\s*Page\s+(\d+)\s*---\s*$/gm;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(editedText)) !== null) {
      matches.push({ page: Number(m[1]), index: m.index });
    }
    return matches;
  }, [editedText]);

  const totalPages = Math.max(pageOffsets.length, detail?.page_count ?? 1);
  const lowConfidenceWords = useMemo(() => {
    const raw = detail?.low_confidence_words ?? [];
    const seen = new Set<string>();
    return raw.filter((item) => {
      const key = `${item.page}:${item.word.toLowerCase()}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [detail?.low_confidence_words]);

  function jumpToIndex(pos: number, length = 0, targetPage?: number) {
    const el = textAreaRef.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(pos, pos + length);
    const linesBefore = editedText.slice(0, pos).split("\n").length - 1;
    el.scrollTop = Math.max(0, linesBefore * 22 - 40);
    if (targetPage) {
      setActivePage(targetPage);
    }
  }

  function handleJumpToPage(pageNum: number, index: number) {
    jumpToIndex(index, 0, pageNum);
  }

  function handleJumpToWord(word: string, pageNum: number) {
    const startSearch = pageOffsets.find((p) => p.page === pageNum)?.index ?? 0;
    let foundIdx = editedText.toLowerCase().indexOf(word.toLowerCase(), startSearch);
    if (foundIdx < 0) {
      foundIdx = editedText.toLowerCase().indexOf(word.toLowerCase());
    }
    if (foundIdx >= 0) {
      jumpToIndex(foundIdx, word.length, pageNum);
    }
  }

  function syncActivePageFromCursor() {
    const el = textAreaRef.current;
    if (!el || pageOffsets.length === 0) return;
    const cursor = el.selectionStart ?? 0;
    let current = pageOffsets[0].page;
    for (const item of pageOffsets) {
      if (item.index <= cursor) current = item.page;
    }
    setActivePage(current);
  }

  const currentStatus = detail?.status || ocrStatus || doc.ocr_status || "Pending";
  const currentConfidence = detail?.confidence_score ?? doc.ocr_confidence;
  const currentSource = detail?.extraction_source ?? null;
  const currentError = detail?.error_message ?? doc.ocr_error;

  return (
    <div className="bg-[#FFFFFF] rounded-[12px] border border-[#E3E8EF] shadow-[0_1px_3px_rgba(16,32,46,0.08)] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[18px] leading-[28px] font-semibold text-[#16202E]">
          OCR Extraction &amp; Review
        </h2>
        <div className="flex items-center gap-2">
          {(currentStatus === "Pending" || currentStatus === "Processing") && (
            <BouncingDots />
          )}
          <StatusBadge label={currentStatus} tone={ocrStatusTone(currentStatus)} />
        </div>
      </div>

      <div className="text-[13px] leading-[18px] text-[#5A6677] flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <span>
          Languages: <strong className="text-[#16202E]">{LANGUAGE_LABELS[languageHint]}</strong>
        </span>
        <span>
          Confidence:{" "}
          <strong className="text-[#16202E]">
            {currentSource === "embedded_pdf"
              ? "Embedded text, no OCR confidence"
              : currentConfidence !== null && currentConfidence !== undefined
                ? `${currentConfidence.toFixed(1)}%`
                : "—"}
          </strong>
        </span>
        {currentSource && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#E8F0FD] text-[#1D5FD1] text-[12px] font-medium">
            <FileText className="w-[14px] h-[14px]" />
            <span>{SOURCE_LABELS[currentSource] || currentSource}</span>
          </span>
        )}
        {totalPages > 1 && (
          <span className="tabular-nums">
            Pages: <strong className="text-[#16202E]">Page {activePage} of {totalPages}</strong>
          </span>
        )}
      </div>

      {doc.verified_at && (
        <div className="flex items-center gap-2 rounded-[8px] bg-[#E3F4EA] border border-[#B7E1C8] px-3 py-2 text-[13px] text-[#146C43]">
          <CheckCircle2 className="w-[18px] h-[18px] shrink-0" />
          <span>
            Verified by <strong>{doc.verified_by_name || "Reviewer"}</strong> on{" "}
            {new Date(doc.verified_at).toLocaleString()}
          </span>
        </div>
      )}

      {currentError && (
        <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-3 py-2 text-sm text-[#B42318]">
          {currentError}
        </div>
      )}
      {error && (
        <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-3 py-2 text-sm text-[#B42318]">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-[6px] bg-[#ECF7F0] border border-[#BBE2CB] px-3 py-2 text-sm text-[#1E7A46]">
          {notice}
        </div>
      )}

      {detectedDates.length > 0 && (
        <div className="rounded-[8px] border border-[#E3E8EF] bg-[#F4F6F8] p-3.5 space-y-2.5">
          <div className="flex items-center gap-2 text-[14px] font-semibold text-[#16202E]">
            <Calendar className="w-[18px] h-[18px] text-[#1D5FD1]" />
            <span>Detected Date(s) from Scan</span>
          </div>
          <p className="text-[13px] leading-[18px] text-[#5A6677]">
            Dates extracted from OCR text with offline E.C. ↔ G.C. equivalents. Review before applying to metadata.
          </p>
          <ul className="space-y-2">
            {detectedDates.map((d, idx) => {
              const ecValid = Boolean(d.ec_year && d.ec_month && d.ec_day);
              const gcFromEc =
                ecValid && d.ec_year && d.ec_month && d.ec_day
                  ? ecToGregorianIso(d.ec_year, d.ec_month, d.ec_day)
                  : null;
              const ecFromGc = d.gregorian_date
                ? gregorianIsoToEc(d.gregorian_date)
                : null;

              const badgeLabel =
                d.calendar === "EC"
                  ? "Ethiopian (E.C.)"
                  : d.calendar === "GC"
                    ? "Gregorian (G.C.)"
                    : "Ambiguous (E.C. or G.C.)";
              const badgeClass =
                d.calendar === "AMBIGUOUS"
                  ? "bg-[#FDF1DC] text-[#8A5300]"
                  : "bg-[#E8F0FD] text-[#1D5FD1]";

              return (
                <li
                  key={`${d.raw_text}-${idx}`}
                  className="rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[13px] font-medium text-[#16202E]">
                      &quot;{d.raw_text}&quot;
                    </span>
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[12px] font-medium ${badgeClass}`}
                    >
                      {badgeLabel}
                    </span>
                  </div>

                  {d.calendar === "EC" && ecValid && (
                    <div className="text-[13px] text-[#5A6677] space-y-1">
                      <div>
                        <strong className="text-[#16202E]">E.C.:</strong>{" "}
                        {formatEcDisplay(d.ec_year!, d.ec_month!, d.ec_day!)}{" "}
                        <span className="mx-1">→</span>{" "}
                        <strong className="text-[#16202E]">G.C.:</strong>{" "}
                        {gcFromEc || d.gregorian_date || "—"}
                      </div>
                      {canEditDocumentDate && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApplyDetectedDate(d, "EC")}
                          className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] border border-[#1D5FD1] text-[#1D5FD1] hover:bg-[#E8F0FD] text-[13px] font-medium cursor-pointer disabled:opacity-60"
                        >
                          <CalendarCheck className="w-[16px] h-[16px]" />
                          <span>Apply Date (E.C. &amp; G.C.)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {d.calendar === "GC" && d.gregorian_date && (
                    <div className="text-[13px] text-[#5A6677] space-y-1">
                      <div>
                        <strong className="text-[#16202E]">G.C.:</strong>{" "}
                        {d.gregorian_date}{" "}
                        <span className="mx-1">→</span>{" "}
                        <strong className="text-[#16202E]">E.C.:</strong>{" "}
                        {ecFromGc
                          ? formatEcDisplay(ecFromGc.year, ecFromGc.month, ecFromGc.day)
                          : "—"}
                      </div>
                      {canEditDocumentDate && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApplyDetectedDate(d, "GC")}
                          className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] border border-[#1D5FD1] text-[#1D5FD1] hover:bg-[#E8F0FD] text-[13px] font-medium cursor-pointer disabled:opacity-60"
                        >
                          <CalendarCheck className="w-[16px] h-[16px]" />
                          <span>Apply Date (G.C. &amp; E.C.)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {d.calendar === "AMBIGUOUS" && (
                    <div className="text-[13px] text-[#5A6677] space-y-2">
                      {ecValid && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            If <strong className="text-[#16202E]">E.C.</strong>:{" "}
                            {formatEcDisplay(d.ec_year!, d.ec_month!, d.ec_day!)} →{" "}
                            {gcFromEc || "—"} G.C.
                          </span>
                          {canEditDocumentDate && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApplyDetectedDate(d, "EC")}
                              className="inline-flex items-center gap-1.5 h-[34px] px-2.5 rounded-[8px] border border-[#1D5FD1] text-[#1D5FD1] hover:bg-[#E8F0FD] text-[12px] font-medium cursor-pointer disabled:opacity-60"
                            >
                              <CalendarCheck className="w-[15px] h-[15px]" />
                              <span>Apply as E.C.</span>
                            </button>
                          )}
                        </div>
                      )}
                      {d.gregorian_date && (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            If <strong className="text-[#16202E]">G.C.</strong>:{" "}
                            {d.gregorian_date} →{" "}
                            {ecFromGc
                              ? formatEcDisplay(ecFromGc.year, ecFromGc.month, ecFromGc.day)
                              : "—"}
                          </span>
                          {canEditDocumentDate && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApplyDetectedDate(d, "GC")}
                              className="inline-flex items-center gap-1.5 h-[34px] px-2.5 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[#16202E] text-[12px] font-medium cursor-pointer disabled:opacity-60"
                            >
                              <CalendarCheck className="w-[15px] h-[15px]" />
                              <span>Apply as G.C.</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {canRunOcr && (
        <div className="space-y-3">
          <div>
            <label htmlFor="ocr-lang-select" className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5">
              OCR Language Mode
            </label>
            <select
              id="ocr-lang-select"
              value={languageHint}
              onChange={(e) => setLanguageHint(e.target.value as "eng+amh" | "eng" | "amh")}
              className="w-full min-w-[260px] h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] text-[#16202E] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            >
              <option value="eng+amh">Mixed (English + Amharic)</option>
              <option value="eng">English Only — cleaner for English tables</option>
              <option value="amh">Amharic Only — cleaner for pure Amharic</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRunOcr(false)}
              className="h-[40px] px-4 rounded-[8px] border border-[#1D5FD1] text-[#1D5FD1] hover:bg-[#E8F0FD] text-[14px] font-medium cursor-pointer disabled:opacity-60"
            >
              {busy ? "Running..." : "Run / Re-run OCR"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRunOcr(true)}
              className="h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[#5A6677] text-[14px] font-medium cursor-pointer disabled:opacity-60"
            >
              Flag Handwritten / Poor Scan
            </button>
          </div>
        </div>
      )}

      {lowConfidenceWords.length > 0 && (
        <div className="rounded-[8px] border border-[#F3D7A5] bg-[#FDF1DC]/50 p-3 space-y-2">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[#8A5300]">
            <AlertTriangle className="w-[18px] h-[18px] shrink-0" />
            <span>Low-Confidence Words ({lowConfidenceWords.length}) — click to locate</span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-auto">
            {lowConfidenceWords.slice(0, 40).map((item, idx) => (
              <button
                key={`${item.word}-${item.page}-${idx}`}
                type="button"
                onClick={() => handleJumpToWord(item.word, item.page)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] bg-[#FDF1DC] border border-[#F3D7A5] text-[12px] text-[#8A5300] hover:bg-[#FCE6BE] cursor-pointer"
                title={`Confidence ${item.confidence}% on page ${item.page}`}
              >
                <span className="font-medium">{item.word}</span>
                <span className="tabular-nums opacity-80">
                  {Math.round(item.confidence)}%{totalPages > 1 ? ` · p.${item.page}` : ""}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {canVerifyOcr && activeOcrResultId ? (
        <div className="space-y-3 pt-1">
          {pageOffsets.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] font-medium text-[#5A6677] mr-1">
                Pages ({pageOffsets.length}):
              </span>
              {pageOffsets.map((p) => (
                <button
                  key={p.page}
                  type="button"
                  onClick={() => handleJumpToPage(p.page, p.index)}
                  className={`h-[28px] px-2.5 rounded-[6px] border text-[12px] font-medium tabular-nums cursor-pointer ${
                    activePage === p.page
                      ? "border-[#1D5FD1] bg-[#E8F0FD] text-[#1D5FD1]"
                      : "border-[#E3E8EF] bg-[#FFFFFF] text-[#5A6677] hover:text-[#16202E]"
                  }`}
                >
                  Page {p.page}
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="ocr-corrected-text" className="block text-[13px] leading-[18px] font-medium text-[#16202E]">
                Extracted Text — {LANGUAGE_LABELS[languageHint]} (editable)
              </label>
              {hasUnsavedChanges && (
                <span className="text-[12px] font-medium text-[#8A5300]">
                  Unsaved text edits
                </span>
              )}
            </div>
            <textarea
              ref={textAreaRef}
              id="ocr-corrected-text"
              rows={14}
              value={editedText}
              onClick={syncActivePageFromCursor}
              onKeyUp={syncActivePageFromCursor}
              onChange={(e) => {
                isDirtyRef.current = true;
                setConfirmVerifyOpen(false);
                setEditedText(e.target.value);
              }}
              placeholder="Extracted or manually transcribed text will appear here..."
              className="w-full min-h-[320px] px-3 py-2.5 border border-[#E3E8EF] rounded-[8px] text-[15px] leading-[1.6] text-[#16202E] bg-[#FFFFFF] resize-y focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            />
          </div>

          <div>
            <label htmlFor="ocr-review-note" className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5">
              Review Note (Optional)
            </label>
            <input
              id="ocr-review-note"
              type="text"
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="e.g. Corrected Amharic header and reference number"
              className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
            />
          </div>

          {hasUnsavedChanges && (
            <p className="text-[13px] text-[#5A6677]">
              Save Draft to save your text changes before clicking Save &amp; Verify.
            </p>
          )}

          {confirmVerifyOpen ? (
            <div className="rounded-[8px] border border-[#B7E1C8] bg-[#E3F4EA]/70 p-3 space-y-2.5">
              <p className="text-[13px] leading-[18px] font-medium text-[#146C43]">
                Confirm verification: this marks the document as Verified and records your name and timestamp in the audit log.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy || hasUnsavedChanges}
                  onClick={() => handleSaveReview(true)}
                  className="h-[40px] px-4 rounded-[8px] bg-[#146C43] hover:bg-[#0F5735] disabled:opacity-60 text-[#FFFFFF] text-[14px] font-medium cursor-pointer"
                >
                  Confirm &amp; Verify
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmVerifyOpen(false)}
                  className="h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[14px] font-medium text-[#16202E] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy || hasUnsavedChanges}
                onClick={() => setConfirmVerifyOpen(true)}
                className="h-[40px] px-4 rounded-[8px] bg-[#146C43] hover:bg-[#0F5735] disabled:opacity-50 text-[#FFFFFF] text-[14px] font-medium cursor-pointer disabled:cursor-not-allowed"
              >
                Save &amp; Verify Document
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSaveReview(false)}
                className="h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[14px] font-medium text-[#16202E] cursor-pointer"
              >
                Save Draft
              </button>
            </div>
          )}
        </div>
      ) : (
        <div>
          <div className="text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5">
            Extracted Text — {LANGUAGE_LABELS[languageHint]}
          </div>
          {editedText ? (
            <pre className="whitespace-pre-wrap text-[15px] leading-[1.6] text-[#16202E] bg-[#F4F6F8] border border-[#E3E8EF] rounded-[8px] p-3 max-h-[360px] overflow-auto">
              {editedText}
            </pre>
          ) : (
            <p className="text-[14px] text-[#5A6677]">
              No extracted text yet. Click &quot;Run / Re-run OCR&quot; or wait for the background OCR worker.
            </p>
          )}
        </div>
      )}

      {detail && detail.history.length > 0 && (
        <div className="pt-3 border-t border-[#D9DEE5] space-y-2">
          <div className="text-sm font-semibold text-[#1B2430]">
            OCR Review History ({detail.history.length})
          </div>
          <ul className="space-y-2 max-h-48 overflow-auto">
            {detail.history.map((h) => (
              <li
                key={h.id}
                className="p-2.5 rounded-[6px] bg-[#F7F8FA] border border-[#D9DEE5] text-sm"
              >
                <div className="flex justify-between gap-2 text-xs text-[#5B6675]">
                  <span className="font-medium text-[#1B2430]">
                    {h.reviewer_name || "Reviewer"}
                  </span>
                  <span>{new Date(h.created_at).toLocaleString()}</span>
                </div>
                {h.review_note && <div className="text-sm text-[#1B2430] mt-1">{h.review_note}</div>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
