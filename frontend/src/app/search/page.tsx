"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BouncingDots } from "@/components/BouncingDots";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import {
  StatusBadge,
  confidentialityTone,
  ocrStatusTone,
} from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { ecYearGregorianRange, formatEcDisplay } from "@/lib/ethiopian-calendar";
import type {
  DocumentTypeItem,
  EthiopianYearItem,
  ProjectItem,
  SearchResponse,
  SearchResultItem,
  SectionItem,
} from "@/lib/types";

function SearchArchiveContent() {
  const searchParams = useSearchParams();
  const urlQuery = searchParams.get("q") || "";

  const [q, setQ] = useState(urlQuery);
  const [ecYear, setEcYear] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [docTypeId, setDocTypeId] = useState("");
  const [ocrStatus, setOcrStatus] = useState("");
  const [confidentiality, setConfidentiality] = useState("");
  const [calendarMode, setCalendarMode] = useState<"EC" | "GC">("EC");

  const [page, setPage] = useState(1);
  const pageSize = 20;

  const [years, setYears] = useState<EthiopianYearItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeItem[]>([]);

  const [items, setItems] = useState<SearchResultItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQ(urlQuery);
    setPage(1);
  }, [urlQuery]);

  useEffect(() => {
    Promise.all([
      apiFetch<EthiopianYearItem[]>("/ethiopian-years"),
      apiFetch<SectionItem[]>("/sections"),
      apiFetch<ProjectItem[]>("/projects"),
      apiFetch<DocumentTypeItem[]>("/document-types"),
    ])
      .then(([y, s, p, dt]) => {
        setYears(y);
        setSections(s);
        setProjects(p);
        setDocTypes(dt);
      })
      .catch(() => {
        // Non-fatal reference load
      });
  }, []);

  const executeSearch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", String(pageSize));
      if (q.trim()) params.set("q", q.trim());
      if (ecYear) params.set("ec_year", ecYear);
      if (sectionId) params.set("section_id", sectionId);
      if (projectId) params.set("project_id", projectId);
      if (docTypeId) params.set("document_type_id", docTypeId);
      if (ocrStatus) params.set("ocr_status", ocrStatus);
      if (confidentiality) params.set("confidentiality_level", confidentiality);

      const res = await apiFetch<SearchResponse>(`/search?${params.toString()}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Search request failed.");
    } finally {
      setLoading(false);
    }
  }, [page, q, ecYear, sectionId, projectId, docTypeId, ocrStatus, confidentiality]);

  useEffect(() => {
    executeSearch();
  }, [executeSearch]);

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    executeSearch();
  }

  function handleClear() {
    setQ("");
    setEcYear("");
    setSectionId("");
    setProjectId("");
    setDocTypeId("");
    setOcrStatus("");
    setConfidentiality("");
    setPage(1);
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const filteredProjects = sectionId
    ? projects.filter((p) => p.section_id === sectionId)
    : projects;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold text-[#1B2430]">Search Archive</h1>
        <p className="text-sm text-[#5B6675] mt-1">
          Search across metadata and extracted English or Amharic OCR text. Results strictly obey your section and confidentiality permissions.
        </p>
      </div>

      {/* Filters above table */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4"
      >
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label htmlFor="search-q" className="block text-sm font-medium text-[#1B2430] mb-1">
              Full-Text Query (English / አማርኛ, Title, Document ID, or Reference)
            </label>
            <input
              id="search-q"
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="e.g. Foundation BOQ, CDADMS-2001EC, ወይም የምህንድስና ሪፖርት"
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            />
          </div>

          <div>
            <label htmlFor="search-year" className="block text-sm font-medium text-[#1B2430] mb-1">
              Ethiopian Year
            </label>
            <select
              id="search-year"
              value={ecYear}
              onChange={(e) => {
                setEcYear(e.target.value);
                setPage(1);
              }}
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

          <div>
            <label htmlFor="search-sec" className="block text-sm font-medium text-[#1B2430] mb-1">
              Section
            </label>
            <select
              id="search-sec"
              value={sectionId}
              onChange={(e) => {
                setSectionId(e.target.value);
                setProjectId("");
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Accessible Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label htmlFor="search-proj" className="block text-sm font-medium text-[#1B2430] mb-1">
              Project
            </label>
            <select
              id="search-proj"
              value={projectId}
              onChange={(e) => {
                setProjectId(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Projects</option>
              {filteredProjects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code}) — {p.section_name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="search-dt" className="block text-sm font-medium text-[#1B2430] mb-1">
              Document Type
            </label>
            <select
              id="search-dt"
              value={docTypeId}
              onChange={(e) => {
                setDocTypeId(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Types</option>
              {docTypes.map((dt) => (
                <option key={dt.id} value={dt.id}>
                  {dt.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="search-ocr" className="block text-sm font-medium text-[#1B2430] mb-1">
              OCR Status
            </label>
            <select
              id="search-ocr"
              value={ocrStatus}
              onChange={(e) => {
                setOcrStatus(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All OCR Statuses</option>
              <option value="Completed">Completed</option>
              <option value="Requires Review">Requires Review</option>
              <option value="Pending">Pending</option>
              <option value="Failed">Failed</option>
            </select>
          </div>

          <div>
            <label htmlFor="search-conf" className="block text-sm font-medium text-[#1B2430] mb-1">
              Confidentiality
            </label>
            <select
              id="search-conf"
              value={confidentiality}
              onChange={(e) => {
                setConfidentiality(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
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
          <div className="text-sm text-[#5B6675]">
            {total} matching document(s)
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-[6px] border border-[#D9DEE5] bg-[#F7F8FA] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCalendarMode("EC")}
                className={`px-2.5 py-1 rounded-[4px] font-medium cursor-pointer ${
                  calendarMode === "EC"
                    ? "bg-[#FFFFFF] text-[#1F5AA6]"
                    : "text-[#5B6675] hover:text-[#1B2430]"
                }`}
              >
                E.C. Dates
              </button>
              <button
                type="button"
                onClick={() => setCalendarMode("GC")}
                className={`px-2.5 py-1 rounded-[4px] font-medium cursor-pointer ${
                  calendarMode === "GC"
                    ? "bg-[#FFFFFF] text-[#1F5AA6]"
                    : "text-[#5B6675] hover:text-[#1B2430]"
                }`}
              >
                G.C. Dates
              </button>
            </div>
            <button
              type="button"
              onClick={handleClear}
              className="px-4 py-2 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] hover:bg-[#F7F8FA] text-sm font-medium text-[#1B2430] cursor-pointer"
            >
              Clear Filters
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium cursor-pointer"
            >
              Search Archive
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
          {error}
        </div>
      )}

      <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
            <tr>
              <th className="px-4 py-3 font-medium">Document ID</th>
              <th className="px-4 py-3 font-medium">Title &amp; Matched Excerpt</th>
              <th className="px-4 py-3 font-medium">Year / Section</th>
              <th className="px-4 py-3 font-medium">Type</th>
              <th className="px-4 py-3 font-medium">Confidentiality</th>
              <th className="px-4 py-3 font-medium">OCR</th>
              <th className="px-4 py-3 font-medium text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9DEE5]">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center">
                  <BouncingDots label="Searching archive..." />
                </td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-[#5B6675]">
                  <div className="space-y-2">
                    <BrandEmptyMark />
                    <div>No authorized documents matched your search.</div>
                  </div>
                </td>
              </tr>
            ) : (
              items.map((doc) => (
                <tr key={doc.id}>
                  <td className="px-4 py-3 font-mono text-[#1F5AA6] whitespace-nowrap align-top">
                    {doc.document_uid}
                  </td>
                  <td className="px-4 py-3 max-w-md align-top">
                    <div className="font-medium text-[#1B2430]">{doc.title}</div>
                    {doc.reference_number && (
                      <div className="text-xs text-[#5B6675]">Ref: {doc.reference_number}</div>
                    )}
                    {doc.snippet && (
                      <div className="text-sm text-[#5B6675] mt-1">{doc.snippet}</div>
                    )}
                    {doc.matched_in.length > 0 && (
                      <div className="mt-1 text-xs text-[#1F5AA6]">
                        Matched in: {doc.matched_in.join(", ")}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top">
                    {calendarMode === "EC" ? (
                      <>
                        <div className="font-medium text-[#1B2430]">
                          {formatEcDisplay(doc.ec_year, doc.ec_month, doc.ec_day)}
                        </div>
                        <div className="text-xs text-[#5B6675]">
                          {doc.gregorian_date || ecYearGregorianRange(doc.ec_year)} G.C.
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="font-medium text-[#1B2430]">
                          {doc.gregorian_date || ecYearGregorianRange(doc.ec_year)} G.C.
                        </div>
                        <div className="text-xs text-[#5B6675]">
                          {formatEcDisplay(doc.ec_year, doc.ec_month, doc.ec_day)}
                        </div>
                      </>
                    )}
                    <div className="text-sm text-[#5B6675] mt-0.5">{doc.section_name}</div>
                    {doc.primary_project_name && (
                      <div className="text-xs text-[#5B6675]">
                        {doc.primary_project_name} ({doc.section_name})
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 align-top">{doc.document_type_name}</td>
                  <td className="px-4 py-3 align-top">
                    <StatusBadge
                      label={doc.confidentiality_level}
                      tone={confidentialityTone(doc.confidentiality_level)}
                    />
                  </td>
                  <td className="px-4 py-3 align-top">
                    <StatusBadge
                      label={doc.ocr_status || "Pending"}
                      tone={ocrStatusTone(doc.ocr_status)}
                    />
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap align-top">
                    <Link
                      href={`/documents/${doc.id}`}
                      className="text-sm font-medium text-[#1F5AA6] hover:underline"
                    >
                      Open Viewer
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {total > pageSize && (
        <div className="flex items-center justify-between text-sm text-[#5B6675]">
          <span>
            Page {page} of {totalPages}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-3 py-1.5 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] disabled:opacity-50 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="px-3 py-1.5 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] disabled:opacity-50 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="p-4"><BouncingDots label="Loading search..." /></div>}>
        <SearchArchiveContent />
      </Suspense>
    </AppShell>
  );
}
