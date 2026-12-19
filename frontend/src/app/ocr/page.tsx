"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { BouncingDots } from "@/components/BouncingDots";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge, ocrStatusTone } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type {
  EthiopianYearItem,
  OCREngineStatus,
  OCRQueueResponse,
  OCRStatus,
  SectionItem,
} from "@/lib/types";

export default function OCRQueuePage() {
  const { hasPermission } = useAuth();
  const canRunOcr = hasPermission("ocr.run") || hasPermission("system.configure");

  const [engineStatus, setEngineStatus] = useState<OCREngineStatus | null>(null);
  const [queue, setQueue] = useState<OCRQueueResponse | null>(null);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [years, setYears] = useState<EthiopianYearItem[]>([]);

  const [statusFilter, setStatusFilter] = useState<string>("");
  const [sectionId, setSectionId] = useState<string>("");
  const [ecYear, setEcYear] = useState<string>("");

  const [loading, setLoading] = useState(true);
  const [processingBatch, setProcessingBatch] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set("status", statusFilter);
      if (sectionId) params.set("section_id", sectionId);
      if (ecYear) params.set("ec_year", ecYear);

      const [eng, qData] = await Promise.all([
        apiFetch<OCREngineStatus>("/ocr/status"),
        apiFetch<OCRQueueResponse>(`/ocr/queue?${params.toString()}`),
      ]);
      setEngineStatus(eng);
      setQueue(qData);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load OCR queue.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sectionId, ecYear]);

  useEffect(() => {
    Promise.all([
      apiFetch<SectionItem[]>("/sections"),
      apiFetch<EthiopianYearItem[]>("/ethiopian-years"),
    ])
      .then(([s, y]) => {
        setSections(s);
        setYears(y);
      })
      .catch(() => {
        // non-fatal
      });
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const pendingOrProcessing =
    (queue?.counts_by_status?.["Pending"] ?? 0) > 0 ||
    (queue?.counts_by_status?.["Processing"] ?? 0) > 0;

  useEffect(() => {
    if (!pendingOrProcessing) return;
    const timer = setInterval(() => {
      loadQueue();
    }, 3000);
    return () => clearInterval(timer);
  }, [pendingOrProcessing, loadQueue]);

  async function handleProcessPending() {
    setProcessingBatch(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ queued?: number; processed?: number; message?: string }>(
        "/ocr/worker/process-pending?limit=10",
        {
          method: "POST",
        }
      );
      setNotice(
        res.message || `Started background OCR for ${res.queued ?? res.processed ?? 0} job(s).`
      );
      await loadQueue();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to run pending OCR batch.");
    } finally {
      setProcessingBatch(false);
    }
  }

  const counts = queue?.counts_by_status || {};

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-semibold text-[#1B2430]">OCR Queue &amp; Verification</h1>
            <p className="text-sm text-[#5B6675] mt-1">
              Monitor English and Amharic OCR jobs, process pending scans, and review flagged documents.
            </p>
          </div>
          {canRunOcr && (
            <button
              type="button"
              disabled={processingBatch}
              onClick={handleProcessPending}
              className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] disabled:opacity-60 text-[#FFFFFF] text-sm font-medium cursor-pointer"
            >
              {processingBatch ? "Processing Batch..." : "Process Pending Queue"}
            </button>
          )}
        </div>

        {/* Local Tesseract OCR Readiness */}
        {engineStatus && (
          <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4 flex flex-wrap items-center justify-between gap-4 text-sm">
            <div className="space-y-1">
              <div className="font-medium text-[#1B2430]">Local Tesseract OCR Engine</div>
              <div className="text-[#5B6675]">
                {engineStatus.available
                  ? `Binary: ${engineStatus.tesseract_cmd} · Threshold: ${engineStatus.confidence_threshold}%`
                  : engineStatus.error || "Tesseract OCR not detected on this server."}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge
                label={engineStatus.available ? "Engine Ready" : "Engine Missing"}
                tone={engineStatus.available ? "success" : "danger"}
              />
              <StatusBadge
                label={engineStatus.has_eng ? "English (eng)" : "Missing eng"}
                tone={engineStatus.has_eng ? "success" : "warning"}
              />
              <StatusBadge
                label={engineStatus.has_amh ? "Amharic (amh)" : "Missing amh"}
                tone={engineStatus.has_amh ? "success" : "warning"}
              />
            </div>
          </div>
        )}

        {/* Queue Status Counts */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
          {(["Pending", "Processing", "Requires Review", "Completed", "Failed"] as OCRStatus[]).map(
            (st) => (
              <div
                key={st}
                className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4 space-y-2"
              >
                <StatusBadge label={st} tone={ocrStatusTone(st)} />
                <div className="text-2xl font-semibold text-[#1B2430]">{counts[st] ?? 0}</div>
              </div>
            )
          )}
        </div>

        {/* Filters */}
        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="ocr-filter-status" className="block text-sm font-medium text-[#1B2430] mb-1">
              OCR Status
            </label>
            <select
              id="ocr-filter-status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Processing">Processing</option>
              <option value="Requires Review">Requires Review</option>
              <option value="Completed">Completed</option>
              <option value="Failed">Failed</option>
            </select>
          </div>

          <div>
            <label htmlFor="ocr-filter-section" className="block text-sm font-medium text-[#1B2430] mb-1">
              Section
            </label>
            <select
              id="ocr-filter-section"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="ocr-filter-year" className="block text-sm font-medium text-[#1B2430] mb-1">
              Ethiopian Year
            </label>
            <select
              id="ocr-filter-year"
              value={ecYear}
              onChange={(e) => setEcYear(e.target.value)}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Years</option>
              {years.map((y) => (
                <option key={y.id} value={String(y.year_ec)}>
                  {y.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-[6px] bg-[#ECF7F0] border border-[#BBE2CB] px-4 py-3 text-sm text-[#1E7A46]">
            {notice}
          </div>
        )}

        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
              <tr>
                <th className="px-4 py-3 font-medium">Document ID</th>
                <th className="px-4 py-3 font-medium">Title &amp; File</th>
                <th className="px-4 py-3 font-medium">Year / Section</th>
                <th className="px-4 py-3 font-medium">Confidence</th>
                <th className="px-4 py-3 font-medium">OCR Status</th>
                <th className="px-4 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9DEE5]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center">
                    <BouncingDots label="Loading OCR queue..." />
                  </td>
                </tr>
              ) : !queue || queue.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5B6675]">
                    <div className="space-y-2">
                      <BrandEmptyMark />
                      <div>No OCR jobs match your selected filters.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                queue.items.map((item) => (
                  <tr key={item.ocr_result_id}>
                    <td className="px-4 py-3 font-mono text-[#1F5AA6] whitespace-nowrap">
                      {item.document_uid}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#1B2430]">{item.title}</div>
                      <div className="text-sm text-[#5B6675]">{item.original_filename}</div>
                      {item.error_message && (
                        <div className="text-xs text-[#B42318] mt-1">{item.error_message}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div>{item.ec_year} E.C.</div>
                      <div className="text-sm text-[#5B6675]">{item.section_name}</div>
                    </td>
                    <td className="px-4 py-3 text-[#1B2430]">
                      {item.confidence_score !== null ? `${item.confidence_score.toFixed(1)}%` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge label={item.status} tone={ocrStatusTone(item.status)} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Link
                        href={`/documents/${item.document_id}`}
                        className="text-sm font-medium text-[#1F5AA6] hover:underline"
                      >
                        Review &amp; Correct
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
