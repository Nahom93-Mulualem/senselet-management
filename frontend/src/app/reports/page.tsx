"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type {
  DigitizationReport,
  DocumentTypeItem,
  EthiopianYearItem,
  SectionItem,
} from "@/lib/types";

export default function DigitizationReportsPage() {
  const { hasPermission } = useAuth();
  const canRegisterPhysical = hasPermission("documents.upload");

  const [report, setReport] = useState<DigitizationReport | null>(null);
  const [years, setYears] = useState<EthiopianYearItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeItem[]>([]);

  const [ecYear, setEcYear] = useState("");
  const [sectionId, setSectionId] = useState("");

  // Optional physical archive registration form
  const [showRegister, setShowRegister] = useState(false);
  const [physTitle, setPhysTitle] = useState("");
  const [physYearId, setPhysYearId] = useState("");
  const [physSectionId, setPhysSectionId] = useState("");
  const [physDocTypeId, setPhysDocTypeId] = useState("");
  const [physRef, setPhysRef] = useState("");
  const [physStatus, setPhysStatus] = useState<"Identified" | "Scanned">("Identified");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch<EthiopianYearItem[]>("/ethiopian-years"),
      apiFetch<SectionItem[]>("/sections"),
      apiFetch<DocumentTypeItem[]>("/document-types?active_only=true"),
    ])
      .then(([y, s, dt]) => {
        setYears(y);
        setSections(s);
        setDocTypes(dt);
        if (y.length > 0) setPhysYearId(y[0].id);
        if (s.length > 0) setPhysSectionId(s[0].id);
        if (dt.length > 0) setPhysDocTypeId(dt[0].id);
      })
      .catch(() => {
        // non-fatal
      });
  }, []);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (ecYear) params.set("ec_year", ecYear);
      if (sectionId) params.set("section_id", sectionId);
      const res = await apiFetch<DigitizationReport>(
        `/reports/digitization${params.toString() ? `?${params.toString()}` : ""}`
      );
      setReport(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load digitization report.");
    } finally {
      setLoading(false);
    }
  }, [ecYear, sectionId]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  async function handleRegisterPhysical(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/documents/register-physical", {
        method: "POST",
        body: JSON.stringify({
          title: physTitle,
          ethiopian_year_id: physYearId,
          section_id: physSectionId,
          document_type_id: physDocTypeId,
          reference_number: physRef || null,
          digitization_status: physStatus,
        }),
      });
      setPhysTitle("");
      setPhysRef("");
      setShowRegister(false);
      setNotice("Physical archive record registered.");
      await loadReport();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not register physical record.");
    }
  }

  const exportParams = new URLSearchParams();
  if (ecYear) exportParams.set("ec_year", ecYear);
  if (sectionId) exportParams.set("section_id", sectionId);
  const exportUrl = `/api/v1/reports/digitization/export${
    exportParams.toString() ? `?${exportParams.toString()}` : ""
  }`;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="bg-[#FFFFFF] rounded-[12px] border border-[#E3E8EF] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <img
              src="/brand/senselet-full.png"
              alt="Senselet Construction P.L.C."
              className="h-12 w-auto object-contain"
            />
            <div className="border-l border-[#E3E8EF] pl-4">
              <h1 className="text-[24px] font-semibold text-[#1B2430]">
                Digitization Progress Reports
              </h1>
              <p className="text-sm text-[#5B6675] mt-0.5">
                Track identified, scanned, uploaded, OCR completed, and verified historical archive documents.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            {canRegisterPhysical && (
              <button
                type="button"
                onClick={() => setShowRegister(!showRegister)}
                className="px-4 py-2 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] hover:bg-[#F7F8FA] text-sm font-medium text-[#1B2430] cursor-pointer"
              >
                {showRegister ? "Close Physical Registration" : "Register Physical Record"}
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] hover:bg-[#F7F8FA] text-sm font-medium text-[#1B2430] cursor-pointer"
            >
              Print / Save PDF
            </button>
            <a
              href={exportUrl}
              className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium"
            >
              Export CSV Report
            </a>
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

        {showRegister && canRegisterPhysical && (
          <form
            onSubmit={handleRegisterPhysical}
            className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#1B2430]">
              Register Physical Archive Box / Document (Pre-Upload)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label htmlFor="phys-title" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Document / Box Title
                </label>
                <input
                  id="phys-title"
                  type="text"
                  required
                  value={physTitle}
                  onChange={(e) => setPhysTitle(e.target.value)}
                  placeholder="e.g. 2004 Engineering Arch Box 12"
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base"
                />
              </div>
              <div>
                <label htmlFor="phys-year" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Ethiopian Year
                </label>
                <select
                  id="phys-year"
                  value={physYearId}
                  onChange={(e) => setPhysYearId(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                >
                  {years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="phys-sec" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Section
                </label>
                <select
                  id="phys-sec"
                  value={physSectionId}
                  onChange={(e) => setPhysSectionId(e.target.value)}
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
                <label htmlFor="phys-dt" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Document Type
                </label>
                <select
                  id="phys-dt"
                  value={physDocTypeId}
                  onChange={(e) => setPhysDocTypeId(e.target.value)}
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
                <label htmlFor="phys-ref" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Reference / Box Code (Optional)
                </label>
                <input
                  id="phys-ref"
                  type="text"
                  value={physRef}
                  onChange={(e) => setPhysRef(e.target.value)}
                  placeholder="BOX-012"
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base"
                />
              </div>
              <div>
                <label htmlFor="phys-stage" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Initial Stage
                </label>
                <select
                  id="phys-stage"
                  value={physStatus}
                  onChange={(e) => setPhysStatus(e.target.value as "Identified" | "Scanned")}
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                >
                  <option value="Identified">Identified (Physical)</option>
                  <option value="Scanned">Scanned (Awaiting Upload)</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-[6px] border border-[#1F5AA6] bg-[#EEF4FC] text-[#1F5AA6] text-sm font-medium cursor-pointer"
              >
                Save Physical Record
              </button>
            </div>
          </form>
        )}

        {/* Filters above report table */}
        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="rep-year" className="block text-sm font-medium text-[#1B2430] mb-1">
              Filter by Ethiopian Year
            </label>
            <select
              id="rep-year"
              value={ecYear}
              onChange={(e) => setEcYear(e.target.value)}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Years (2001–2019+ E.C.)</option>
              {years.map((y) => (
                <option key={y.id} value={String(y.year_ec)}>
                  {y.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-sec" className="block text-sm font-medium text-[#1B2430] mb-1">
              Filter by Organizational Section
            </label>
            <select
              id="rep-sec"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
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

        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
              <tr>
                <th className="px-4 py-3 font-medium">Ethiopian Year</th>
                <th className="px-4 py-3 font-medium">Section</th>
                <th className="px-4 py-3 font-medium text-right">Identified</th>
                <th className="px-4 py-3 font-medium text-right">Scanned</th>
                <th className="px-4 py-3 font-medium text-right">Uploaded</th>
                <th className="px-4 py-3 font-medium text-right">OCR Done</th>
                <th className="px-4 py-3 font-medium text-right">Verified</th>
                <th className="px-4 py-3 font-medium text-right">Pending</th>
                <th className="px-4 py-3 font-medium text-right">Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9DEE5]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[#5B6675]">
                    Loading digitization progress report...
                  </td>
                </tr>
              ) : !report || report.rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[#5B6675]">
                    <div className="space-y-2">
                      <BrandEmptyMark />
                      <div>No digitization records found for the selected year and section.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                <>
                  {report.rows.map((r) => (
                    <tr key={`${r.ec_year}-${r.section_id}`}>
                      <td className="px-4 py-3 font-medium text-[#1B2430]">{r.ec_year} E.C.</td>
                      <td className="px-4 py-3 text-[#1B2430]">
                        {r.section_name}{" "}
                        <span className="text-xs text-[#5B6675]">({r.section_code})</span>
                      </td>
                      <td className="px-4 py-3 text-right">{r.total_identified}</td>
                      <td className="px-4 py-3 text-right">{r.scanned_count}</td>
                      <td className="px-4 py-3 text-right">{r.uploaded_count}</td>
                      <td className="px-4 py-3 text-right">{r.ocr_completed_count}</td>
                      <td className="px-4 py-3 text-right font-medium text-[#1E7A46]">
                        {r.verified_count}
                      </td>
                      <td className="px-4 py-3 text-right text-[#8A5A00]">
                        {r.pending_digitization_count}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <StatusBadge
                          label={`${r.completion_pct}%`}
                          tone={r.completion_pct >= 80 ? "success" : "warning"}
                        />
                      </td>
                    </tr>
                  ))}
                  {report.totals && (
                    <tr className="bg-[#F7F8FA] font-semibold text-[#1B2430]">
                      <td className="px-4 py-3" colSpan={2}>
                        Total ({report.rows.length} group(s))
                      </td>
                      <td className="px-4 py-3 text-right">{report.totals.total_identified}</td>
                      <td className="px-4 py-3 text-right">{report.totals.scanned_count}</td>
                      <td className="px-4 py-3 text-right">{report.totals.uploaded_count}</td>
                      <td className="px-4 py-3 text-right">{report.totals.ocr_completed_count}</td>
                      <td className="px-4 py-3 text-right text-[#1E7A46]">
                        {report.totals.verified_count}
                      </td>
                      <td className="px-4 py-3 text-right text-[#8A5A00]">
                        {report.totals.pending_digitization_count}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <StatusBadge
                          label={`${report.totals.completion_pct}%`}
                          tone={report.totals.completion_pct >= 80 ? "success" : "primary"}
                        />
                      </td>
                    </tr>
                  )}
                </>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
