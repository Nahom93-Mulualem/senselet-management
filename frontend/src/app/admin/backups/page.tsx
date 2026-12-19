"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge, type StatusTone } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import type { BackupOverview, BackupRecordItem, BackupStatus, BackupType } from "@/lib/types";

function backupStatusTone(status: BackupStatus): StatusTone {
  switch (status) {
    case "verified":
    case "restored":
      return "success";
    case "completed":
    case "in_progress":
      return "primary";
    case "failed":
      return "danger";
    default:
      return "neutral";
  }
}

export default function BackupsPage() {
  const [overview, setOverview] = useState<BackupOverview | null>(null);
  const [backupType, setBackupType] = useState<BackupType>("full");
  const [storageTier, setStorageTier] = useState("local_primary");
  const [notes, setNotes] = useState("");
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<BackupOverview>("/backups");
      setOverview(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load backup records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  async function handleCreateBackup(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await apiFetch<BackupRecordItem>("/backups", {
        method: "POST",
        body: JSON.stringify({
          backup_type: backupType,
          storage_tier: storageTier,
          notes: notes.trim() || null,
        }),
      });
      setNotes("");
      setNotice(
        created.status === "failed"
          ? `Backup recorded as failed: ${created.notes || "check logs"}`
          : `Backup created: ${created.file_path}`
      );
      await loadBackups();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Backup creation failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/backups/${id}/verify`, { method: "POST" });
      setNotice("Backup SHA-256 checksum and archive integrity verified.");
      await loadBackups();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Backup verification failed.");
      await loadBackups();
    } finally {
      setBusy(false);
    }
  }

  async function handleRestore(id: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ message: string }>(`/backups/${id}/restore`, {
        method: "POST",
        body: JSON.stringify({ confirm_restore: true }),
      });
      setConfirmRestoreId(null);
      setNotice(res.message);
      await loadBackups();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Restore failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[24px] font-semibold text-[#1B2430]">Backups &amp; Recovery</h1>
          <p className="text-sm text-[#5B6675] mt-1">
            Manage database and document file backups, checksum verification, and 3-2-1 recovery procedures.
          </p>
        </div>

        {/* 3-2-1 Strategy Summary */}
        {overview && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
              <div className="text-sm text-[#5B6675]">Total Backups</div>
              <div className="text-2xl font-semibold text-[#1B2430] mt-1">
                {overview.total_backups}
              </div>
            </div>
            <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
              <div className="text-sm text-[#5B6675]">Verified Copies</div>
              <div className="text-2xl font-semibold text-[#1E7A46] mt-1">
                {overview.verified_backups}
              </div>
            </div>
            <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4">
              <div className="text-sm text-[#5B6675]">Failed Backups</div>
              <div className="text-2xl font-semibold text-[#B42318] mt-1">
                {overview.failed_backups}
              </div>
            </div>
            <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-4 flex flex-col justify-between">
              <div className="text-sm text-[#5B6675]">3-2-1 Secondary NAS</div>
              <div className="mt-2">
                <StatusBadge
                  label={overview.secondary_nas_configured ? "Configured" : "Local Only"}
                  tone={overview.secondary_nas_configured ? "success" : "warning"}
                />
              </div>
            </div>
          </div>
        )}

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

        {/* Create Backup Form */}
        <form
          onSubmit={handleCreateBackup}
          className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4"
        >
          <h2 className="text-base font-semibold text-[#1B2430]">Run New Backup</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label htmlFor="bkp-type" className="block text-sm font-medium text-[#1B2430] mb-1">
                Backup Scope
              </label>
              <select
                id="bkp-type"
                value={backupType}
                onChange={(e) => setBackupType(e.target.value as BackupType)}
                className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
              >
                <option value="full">Full (Database + Document Files)</option>
                <option value="database">Database Only (PostgreSQL)</option>
                <option value="files">Document Files Only (Originals)</option>
              </select>
            </div>
            <div>
              <label htmlFor="bkp-tier" className="block text-sm font-medium text-[#1B2430] mb-1">
                3-2-1 Storage Tier
              </label>
              <select
                id="bkp-tier"
                value={storageTier}
                onChange={(e) => setStorageTier(e.target.value)}
                className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
              >
                <option value="local_primary">Local Server Primary</option>
                <option value="secondary_nas">Secondary NAS Mirror</option>
                <option value="offsite_copy">Offline / External Drive Copy</option>
              </select>
            </div>
            <div>
              <label htmlFor="bkp-notes" className="block text-sm font-medium text-[#1B2430] mb-1">
                Notes (Optional)
              </label>
              <input
                id="bkp-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Monthly archive snapshot"
                className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] disabled:opacity-60 text-[#FFFFFF] text-sm font-medium cursor-pointer"
            >
              {busy ? "Running Backup..." : "Create Backup"}
            </button>
          </div>
        </form>

        {/* Backup Records Table */}
        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
              <tr>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium">Type &amp; Tier</th>
                <th className="px-4 py-3 font-medium">Artifact &amp; SHA-256</th>
                <th className="px-4 py-3 font-medium">Size</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9DEE5]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5B6675]">
                    Loading backup records...
                  </td>
                </tr>
              ) : !overview || overview.records.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5B6675]">
                    <div className="space-y-2">
                      <BrandEmptyMark />
                      <div>No backups recorded yet. Create your first backup above.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                overview.records.map((rec) => (
                  <tr key={rec.id}>
                    <td className="px-4 py-3 whitespace-nowrap text-xs text-[#5B6675]">
                      <div>{new Date(rec.created_at).toLocaleString()}</div>
                      <div>{rec.initiated_by_name || "System"}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#1B2430] capitalize">{rec.backup_type}</div>
                      <div className="text-xs text-[#5B6675]">{rec.storage_tier}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-mono text-xs text-[#1B2430]">{rec.file_path}</div>
                      {rec.checksum && (
                        <div className="font-mono text-xs text-[#5B6675]">
                          {rec.checksum.slice(0, 16)}...
                        </div>
                      )}
                      {rec.notes && <div className="text-xs text-[#5B6675] mt-0.5">{rec.notes}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-[#1B2430]">
                      {rec.size_bytes !== null ? `${(rec.size_bytes / 1024).toFixed(1)} KB` : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge label={rec.status} tone={backupStatusTone(rec.status)} />
                      {rec.verified_at && (
                        <div className="text-xs text-[#5B6675] mt-1">
                          Verified {new Date(rec.verified_at).toLocaleDateString()}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap space-x-3">
                      {rec.status !== "failed" && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleVerify(rec.id)}
                            className="text-sm font-medium text-[#1F5AA6] hover:underline cursor-pointer"
                          >
                            Verify Integrity
                          </button>
                          {confirmRestoreId === rec.id ? (
                            <span className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRestore(rec.id)}
                                className="text-sm font-medium text-[#B42318] hover:underline cursor-pointer"
                              >
                                Confirm Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRestoreId(null)}
                                className="text-sm text-[#5B6675] hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmRestoreId(rec.id)}
                              className="text-sm font-medium text-[#8A5A00] hover:underline cursor-pointer"
                            >
                              Restore
                            </button>
                          )}
                        </>
                      )}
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
