"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { DocumentTypeItem, EthiopianYearItem } from "@/lib/types";

export default function MetadataAdminPage() {
  const { hasPermission } = useAuth();
  const canManageYears = hasPermission("years.manage");
  const canManageDocTypes = hasPermission("document_types.manage");

  const [years, setYears] = useState<EthiopianYearItem[]>([]);
  const [docTypes, setDocTypes] = useState<DocumentTypeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newYear, setNewYear] = useState("");
  const [newTypeCode, setNewTypeCode] = useState("");
  const [newTypeName, setNewTypeName] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [y, dt] = await Promise.all([
        apiFetch<EthiopianYearItem[]>("/ethiopian-years"),
        apiFetch<DocumentTypeItem[]>("/document-types"),
      ]);
      setYears(y);
      setDocTypes(dt);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load metadata.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleAddYear(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/ethiopian-years", {
        method: "POST",
        body: JSON.stringify({ year_ec: Number(newYear) }),
      });
      setNewYear("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add Ethiopian year.");
    }
  }

  async function handleAddDocType(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/document-types", {
        method: "POST",
        body: JSON.stringify({ code: newTypeCode, name: newTypeName }),
      });
      setNewTypeCode("");
      setNewTypeName("");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add document type.");
    }
  }

  async function handleToggleDocType(dt: DocumentTypeItem) {
    setError(null);
    try {
      await apiFetch(`/document-types/${dt.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !dt.is_active }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update document type.");
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[24px] font-semibold text-[#1B2430]">
            Ethiopian Calendar Years &amp; Document Types
          </h1>
          <p className="text-sm text-[#5B6675] mt-1">
            Dynamically manage archive years (2001–2019+ E.C.) and document categories without changing code.
          </p>
        </div>

        {error && (
          <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#1B2430]">
              Ethiopian Calendar Years ({years.length})
            </h2>

            {canManageYears && (
              <form onSubmit={handleAddYear} className="flex flex-wrap items-end gap-3">
                <div className="flex-1 min-w-40">
                  <label htmlFor="new-ec-year" className="block text-sm font-medium text-[#1B2430] mb-1">
                    Ethiopian Year (E.C.)
                  </label>
                  <input
                    id="new-ec-year"
                    type="number"
                    min={1990}
                    max={2100}
                    required
                    placeholder="e.g. 2020"
                    value={newYear}
                    onChange={(e) => setNewYear(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[6px] border border-[#1F5AA6] text-[#1F5AA6] hover:bg-[#EEF4FC] text-sm font-medium cursor-pointer"
                >
                  Add Year
                </button>
              </form>
            )}

            {loading ? (
              <div className="text-sm text-[#5B6675]">Loading years...</div>
            ) : years.length === 0 ? (
              <div className="text-sm text-[#5B6675]">No Ethiopian years configured.</div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {years.map((y) => (
                  <span
                    key={y.id}
                    className="px-3 py-1 rounded-[6px] bg-[#F7F8FA] border border-[#D9DEE5] text-[#1B2430] text-sm font-medium"
                  >
                    {y.label}
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4">
            <h2 className="text-base font-semibold text-[#1B2430]">
              Document Types ({docTypes.length})
            </h2>

            {canManageDocTypes && (
              <form onSubmit={handleAddDocType} className="flex flex-wrap items-end gap-3">
                <div className="w-36">
                  <label htmlFor="dt-code" className="block text-sm font-medium text-[#1B2430] mb-1">
                    Type Code
                  </label>
                  <input
                    id="dt-code"
                    type="text"
                    required
                    placeholder="PERMIT"
                    value={newTypeCode}
                    onChange={(e) => setNewTypeCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                  />
                </div>
                <div className="flex-1 min-w-44">
                  <label htmlFor="dt-name" className="block text-sm font-medium text-[#1B2430] mb-1">
                    Document Type Name
                  </label>
                  <input
                    id="dt-name"
                    type="text"
                    required
                    placeholder="Work Permit"
                    value={newTypeName}
                    onChange={(e) => setNewTypeName(e.target.value)}
                    className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium cursor-pointer"
                >
                  Add Type
                </button>
              </form>
            )}

            {loading ? (
              <div className="text-sm text-[#5B6675]">Loading document types...</div>
            ) : docTypes.length === 0 ? (
              <div className="text-sm text-[#5B6675]">No document types found.</div>
            ) : (
              <div className="divide-y divide-[#D9DEE5]">
                {docTypes.map((dt) => (
                  <div key={dt.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <span className="font-mono text-[#5B6675] mr-2">{dt.code}</span>
                      <span className="text-[#1B2430] font-medium">{dt.name}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <StatusBadge
                        label={dt.is_active ? "Active" : "Inactive"}
                        tone={dt.is_active ? "success" : "neutral"}
                      />
                      {canManageDocTypes && (
                        <button
                          type="button"
                          onClick={() => handleToggleDocType(dt)}
                          className="text-sm font-medium text-[#1F5AA6] hover:underline cursor-pointer"
                        >
                          {dt.is_active ? "Deactivate" : "Activate"}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
