"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { BouncingDots } from "@/components/BouncingDots";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { DashboardSummary } from "@/lib/types";

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    setError(null);
    apiFetch<DashboardSummary>("/dashboard")
      .then(setSummary)
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : "Failed to load dashboard summary.");
      })
      .finally(() => setLoading(false));
  }, [user]);

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-semibold text-[#1B2430]">
              Welcome, {user?.full_name}
            </h1>
            <p className="text-sm text-[#5B6675] mt-1">
              Roles: <span className="font-medium text-[#1B2430]">{user?.roles.join(", ") || "None"}</span>
              {user?.sections && user.sections.length > 0 && (
                <>
                  {" · "}Sections:{" "}
                  <span className="font-medium text-[#1B2430]">
                    {user.sections.map((s) => s.name).join(", ")}
                  </span>
                </>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {summary && (
              <StatusBadge
                label={
                  summary.scope === "organization"
                    ? "Organization-Wide Scope"
                    : "Section-Scoped View"
                }
                tone="primary"
              />
            )}
            {hasPermission("documents.upload") && (
              <Link
                href="/documents/upload"
                className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium"
              >
                Upload Document
              </Link>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
            {error}
          </div>
        )}

        {loading ? (
          <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-8 text-center">
            <BouncingDots label="Loading archive statistics..." />
          </div>
        ) : summary ? (
          <>
            {/* Key Metrics */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
                <div className="text-sm text-[#5B6675]">Total Registered</div>
                <div className="text-2xl font-semibold text-[#1B2430] mt-1">
                  {summary.total_registered_documents}
                </div>
              </div>
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
                <div className="text-sm text-[#5B6675]">Scanned / Uploaded</div>
                <div className="text-2xl font-semibold text-[#1B2430] mt-1">
                  {summary.total_scanned_or_uploaded}
                </div>
              </div>
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
                <div className="text-sm text-[#5B6675]">Pending OCR</div>
                <div className="text-2xl font-semibold text-[#1F5AA6] mt-1">
                  {summary.documents_pending_ocr}
                </div>
              </div>
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
                <div className="text-sm text-[#5B6675]">Requires Verification</div>
                <div className="text-2xl font-semibold text-[#8A5A00] mt-1">
                  {summary.documents_requiring_verification}
                </div>
              </div>
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
                <div className="text-sm text-[#5B6675]">Verified Progress</div>
                <div className="text-2xl font-semibold text-[#1E7A46] mt-1">
                  {summary.digitization_completion_pct}%
                </div>
                <div className="text-xs text-[#5B6675] mt-0.5">
                  {summary.documents_verified} verified
                </div>
              </div>
            </div>

            {/* Breakdown Tables */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* By Ethiopian Year */}
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#D9DEE5] font-semibold text-base text-[#1B2430]">
                  Documents by Ethiopian Year
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Year</th>
                      <th className="px-4 py-2.5 font-medium text-right">Documents</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9DEE5]">
                    {summary.by_year.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="px-4 py-6 text-center text-[#5B6675]">
                          <div className="space-y-1.5">
                            <BrandEmptyMark className="w-10 h-10" />
                            <div>No documents registered yet.</div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      summary.by_year.map((row) => (
                        <tr key={row.ec_year}>
                          <td className="px-4 py-2.5 font-medium text-[#1B2430]">{row.label}</td>
                          <td className="px-4 py-2.5 text-right text-[#1B2430]">{row.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* By Section */}
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#D9DEE5] font-semibold text-base text-[#1B2430]">
                  Documents by Section
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Section</th>
                      <th className="px-4 py-2.5 font-medium text-right">Documents</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9DEE5]">
                    {summary.by_section.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="px-4 py-6 text-center text-[#5B6675]">
                          <div className="space-y-1.5">
                            <BrandEmptyMark className="w-10 h-10" />
                            <div>No section documents recorded yet.</div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      summary.by_section.map((row) => (
                        <tr key={row.section_id}>
                          <td className="px-4 py-2.5 font-medium text-[#1B2430]">
                            {row.section_name}{" "}
                            <span className="text-xs text-[#5B6675]">({row.section_code})</span>
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#1B2430]">{row.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* By Project */}
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-hidden">
                <div className="px-4 py-3 border-b border-[#D9DEE5] font-semibold text-base text-[#1B2430]">
                  Documents by Project
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Project</th>
                      <th className="px-4 py-2.5 font-medium text-right">Documents</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9DEE5]">
                    {summary.by_project.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="px-4 py-6 text-center text-[#5B6675]">
                          <div className="space-y-1.5">
                            <BrandEmptyMark className="w-10 h-10" />
                            <div>No project-linked documents yet.</div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      summary.by_project.map((row) => (
                        <tr key={row.project_id}>
                          <td className="px-4 py-2.5 font-medium text-[#1B2430]">
                            <span className="font-mono text-xs text-[#1D5FD1] mr-1.5">[{row.project_code}]</span>
                            {row.project_name}{" "}
                            <span className="text-xs text-[#5B6675]">— {row.section_name} ({row.section_code})</span>
                          </td>
                          <td className="px-4 py-2.5 text-right text-[#1B2430]">{row.count}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Digitization Pipeline & Recent Activities */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-3">
                <h2 className="text-base font-semibold text-[#1B2430]">Digitization Stage Breakdown</h2>
                <div className="divide-y divide-[#D9DEE5] text-sm">
                  {Object.entries(summary.by_digitization_status).map(([stage, count]) => (
                    <div key={stage} className="py-2 flex items-center justify-between">
                      <span className="text-[#1B2430]">{stage.replace("_", " ")}</span>
                      <span className="font-semibold text-[#1B2430]">{count}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-hidden">
                <div className="px-5 py-3 border-b border-[#D9DEE5] font-semibold text-base text-[#1B2430]">
                  Recent Activity
                </div>
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Action</th>
                      <th className="px-4 py-2.5 font-medium">User</th>
                      <th className="px-4 py-2.5 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D9DEE5]">
                    {summary.recent_activities.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-[#5B6675]">
                          <div className="space-y-1.5">
                            <BrandEmptyMark className="w-10 h-10" />
                            <div>No recent activities recorded.</div>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      summary.recent_activities.map((act) => (
                        <tr key={act.id}>
                          <td className="px-4 py-2.5 font-medium text-[#1B2430]">
                            {act.action}
                            {act.document_id && (
                              <Link
                                href={`/documents/${act.document_id}`}
                                className="ml-2 text-xs text-[#1F5AA6] hover:underline"
                              >
                                View
                              </Link>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-[#5B6675]">
                            {act.actor_name || act.actor_username || "System"}
                          </td>
                          <td className="px-4 py-2.5 text-right text-xs text-[#5B6675] whitespace-nowrap">
                            {new Date(act.created_at).toLocaleString()}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
