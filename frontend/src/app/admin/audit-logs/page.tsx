"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge, type StatusTone } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import type { AuditLogItem, AuditLogListResponse } from "@/lib/types";

function actionTone(action: string): StatusTone {
  if (action.includes("FAILED") || action.includes("DEACTIVATED") || action.includes("DELETED")) {
    return "danger";
  }
  if (action.includes("VERIFIED") || action.includes("CREATED") || action === "LOGIN") {
    return "success";
  }
  if (action.includes("PERMISSION") || action.includes("PASSWORD") || action.includes("OCR")) {
    return "warning";
  }
  return "primary";
}

export default function AuditLogsPage() {
  const [items, setItems] = useState<AuditLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const pageSize = 30;

  const [actionFilter, setActionFilter] = useState("");
  const [entityTypeFilter, setEntityTypeFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("page_size", String(pageSize));
      if (actionFilter.trim()) params.set("action", actionFilter.trim());
      if (entityTypeFilter.trim()) params.set("entity_type", entityTypeFilter.trim());

      const res = await apiFetch<AuditLogListResponse>(`/audit-logs?${params.toString()}`);
      setItems(res.items);
      setTotal(res.total);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  }, [page, actionFilter, entityTypeFilter]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[24px] font-semibold text-[#1B2430]">System Audit Logs</h1>
          <p className="text-sm text-[#5B6675] mt-1">
            Immutable activity trail covering logins, uploads, downloads, metadata updates, OCR corrections, and permission changes.
          </p>
        </div>

        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label htmlFor="audit-action" className="block text-sm font-medium text-[#1B2430] mb-1">
              Action
            </label>
            <select
              id="audit-action"
              value={actionFilter}
              onChange={(e) => {
                setActionFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Actions</option>
              <option value="LOGIN">LOGIN</option>
              <option value="LOGIN_FAILED">LOGIN_FAILED</option>
              <option value="DOCUMENT_UPLOADED">DOCUMENT_UPLOADED</option>
              <option value="DOCUMENT_VIEWED">DOCUMENT_VIEWED</option>
              <option value="DOCUMENT_DOWNLOADED">DOCUMENT_DOWNLOADED</option>
              <option value="DOCUMENT_DEACTIVATED">DOCUMENT_DEACTIVATED</option>
              <option value="METADATA_UPDATED">METADATA_UPDATED</option>
              <option value="OCR_VERIFIED">OCR_VERIFIED</option>
              <option value="OCR_CORRECTED">OCR_CORRECTED</option>
              <option value="USER_CREATED">USER_CREATED</option>
              <option value="ROLE_PERMISSIONS_UPDATED">ROLE_PERMISSIONS_UPDATED</option>
              <option value="PERMISSION_CHANGE">PERMISSION_CHANGE</option>
              <option value="BACKUP_RUN">BACKUP_RUN</option>
              <option value="BACKUP_RESTORE">BACKUP_RESTORE</option>
            </select>
          </div>

          <div>
            <label htmlFor="audit-entity" className="block text-sm font-medium text-[#1B2430] mb-1">
              Entity Type
            </label>
            <select
              id="audit-entity"
              value={entityTypeFilter}
              onChange={(e) => {
                setEntityTypeFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
            >
              <option value="">All Entities</option>
              <option value="document">document</option>
              <option value="document_file">document_file</option>
              <option value="ocr_result">ocr_result</option>
              <option value="user">user</option>
              <option value="role">role</option>
              <option value="section">section</option>
              <option value="project">project</option>
              <option value="backup_record">backup_record</option>
            </select>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setActionFilter("");
                setEntityTypeFilter("");
                setPage(1);
              }}
              className="px-4 py-2 rounded-[6px] border border-[#D9DEE5] bg-[#FFFFFF] hover:bg-[#F7F8FA] text-sm font-medium text-[#1B2430] cursor-pointer"
            >
              Clear Filters
            </button>
          </div>
        </div>

        {error && (
          <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
            {error}
          </div>
        )}

        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
              <tr>
                <th className="px-4 py-3 font-medium">Timestamp</th>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Action</th>
                <th className="px-4 py-3 font-medium">Entity</th>
                <th className="px-4 py-3 font-medium">Details</th>
                <th className="px-4 py-3 font-medium">IP Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9DEE5]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5B6675]">
                    Loading audit logs...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5B6675]">
                    <div className="space-y-2">
                      <BrandEmptyMark />
                      <div>No audit records found.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                items.map((log) => (
                  <tr key={log.id}>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-[#5B6675]">
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#1B2430]">
                        {log.full_name || "System"}
                      </div>
                      {log.username && (
                        <div className="text-xs text-[#5B6675]">@{log.username}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge label={log.action} tone={actionTone(log.action)} />
                    </td>
                    <td className="px-4 py-3 text-[#1B2430]">
                      <span>{log.entity_type}</span>
                      {log.document_id && (
                        <Link
                          href={`/documents/${log.document_id}`}
                          className="ml-2 text-xs font-medium text-[#1F5AA6] hover:underline"
                        >
                          Document
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono text-[#5B6675] max-w-xs truncate">
                      {log.details ? JSON.stringify(log.details) : "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-[#5B6675] whitespace-nowrap">
                      {log.ip_address || "—"}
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
              Page {page} of {totalPages} ({total} events)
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
    </AppShell>
  );
}
