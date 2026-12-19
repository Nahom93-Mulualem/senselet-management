"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BouncingDots } from "@/components/BouncingDots";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { SectionItem } from "@/lib/types";

export default function SectionsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("sections.manage");

  const [sections, setSections] = useState<SectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isRestricted, setIsRestricted] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");

  const loadSections = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<SectionItem[]>("/sections");
      setSections(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load sections.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSections();
  }, [loadSections]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch<SectionItem>("/sections", {
        method: "POST",
        body: JSON.stringify({
          code,
          name,
          description: description || null,
          is_restricted_domain: isRestricted,
        }),
      });
      setCode("");
      setName("");
      setDescription("");
      setIsRestricted(false);
      await loadSections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not create section.");
    }
  }

  async function handleSaveEdit(sectionId: string) {
    setError(null);
    const cleanedCode = editCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (cleanedCode.length < 2 || cleanedCode.length > 8) {
      setError("Section code must be 2 to 8 letters or digits.");
      return;
    }
    try {
      await apiFetch(`/sections/${sectionId}`, {
        method: "PATCH",
        body: JSON.stringify({ code: cleanedCode, name: editName }),
      });
      setEditingId(null);
      await loadSections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update section.");
    }
  }

  async function handleToggleActive(section: SectionItem) {
    setError(null);
    try {
      await apiFetch(`/sections/${section.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !section.is_active }),
      });
      await loadSections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update section status.");
    }
  }

  async function handleDelete(section: SectionItem) {
    setError(null);
    try {
      await apiFetch(`/sections/${section.id}`, { method: "DELETE" });
      await loadSections();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete section.");
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[24px] font-semibold text-[#1B2430]">Organizational Sections</h1>
          <p className="text-sm text-[#5B6675] mt-1">
            Departments and archive units. Active sections appear automatically in document classification forms.
          </p>
        </div>

        {error && (
          <div className="rounded-[6px] bg-[#FDF0EF] border border-[#F0C4C0] px-4 py-3 text-sm text-[#B42318]">
            {error}
          </div>
        )}

        {canManage && (
          <form
            onSubmit={handleCreate}
            className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] p-5 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#1B2430]">Add New Section</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label htmlFor="sec-code" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Section Code (2–8 chars)
                </label>
                <input
                  id="sec-code"
                  type="text"
                  required
                  minLength={2}
                  maxLength={8}
                  placeholder="e.g. ENG, STO, TRL"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8))}
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base font-mono bg-[#FFFFFF]"
                />
              </div>
              <div>
                <label htmlFor="sec-name" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Section Name
                </label>
                <input
                  id="sec-name"
                  type="text"
                  required
                  placeholder="Quality Assurance"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                />
              </div>
              <div className="md:col-span-2">
                <label htmlFor="sec-desc" className="block text-sm font-medium text-[#1B2430] mb-1">
                  Description
                </label>
                <input
                  id="sec-desc"
                  type="text"
                  placeholder="Optional description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-[#D9DEE5] rounded-[6px] text-base bg-[#FFFFFF]"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <label htmlFor="sec-restricted" className="inline-flex items-center gap-2 text-sm text-[#1B2430]">
                <input
                  id="sec-restricted"
                  type="checkbox"
                  checked={isRestricted}
                  onChange={(e) => setIsRestricted(e.target.checked)}
                />
                <span>Restricted domain (extra HR/Finance confidentiality rules)</span>
              </label>
              <button
                type="submit"
                className="px-4 py-2 rounded-[6px] bg-[#1F5AA6] hover:bg-[#194A8A] text-[#FFFFFF] text-sm font-medium cursor-pointer"
              >
                Create Section
              </button>
            </div>
          </form>
        )}

        <div className="bg-[#FFFFFF] rounded-[6px] border border-[#D9DEE5] overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7F8FA] border-b border-[#D9DEE5] text-[#5B6675]">
              <tr>
                <th className="px-4 py-3 font-medium">Code</th>
                <th className="px-4 py-3 font-medium">Section Name</th>
                <th className="px-4 py-3 font-medium">Access Domain</th>
                <th className="px-4 py-3 font-medium">Records</th>
                <th className="px-4 py-3 font-medium">Status</th>
                {canManage && <th className="px-4 py-3 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9DEE5]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center">
                    <BouncingDots label="Loading sections..." />
                  </td>
                </tr>
              ) : sections.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-[#5B6675]">
                    <div className="space-y-2">
                      <BrandEmptyMark />
                      <div>No organizational sections found.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                sections.map((sec) => (
                  <tr key={sec.id}>
                    <td className="px-4 py-3 font-mono font-semibold text-[#1F5AA6]">
                      {editingId === sec.id ? (
                        <input
                          id={`edit-code-${sec.id}`}
                          aria-label="Section code"
                          type="text"
                          minLength={2}
                          maxLength={8}
                          value={editCode}
                          onChange={(e) => setEditCode(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8))}
                          className="w-24 px-2 py-1 border border-[#D9DEE5] rounded-[6px] text-sm font-mono text-[#16202E]"
                        />
                      ) : (
                        sec.code
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {editingId === sec.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor={`edit-${sec.id}`} className="sr-only">
                            New section name
                          </label>
                          <input
                            id={`edit-${sec.id}`}
                            type="text"
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="px-2 py-1 border border-[#D9DEE5] rounded-[6px] text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEdit(sec.id)}
                            className="px-3 py-1 rounded-[6px] border border-[#1F5AA6] text-[#1F5AA6] text-sm font-medium cursor-pointer"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="px-3 py-1 rounded-[6px] border border-[#D9DEE5] text-[#5B6675] text-sm cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div>
                          <div className="font-medium text-[#1B2430]">{sec.name}</div>
                          {sec.description && (
                            <div className="text-sm text-[#5B6675]">{sec.description}</div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {sec.is_restricted_domain ? (
                        <StatusBadge label="Restricted Domain" tone="warning" />
                      ) : (
                        <StatusBadge label="Standard" tone="neutral" />
                      )}
                    </td>
                    <td className="px-4 py-3 text-[#5B6675]">
                      {sec.project_count} projects · {sec.document_count} docs
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={sec.is_active ? "Active" : "Inactive"}
                        tone={sec.is_active ? "success" : "neutral"}
                      />
                    </td>
                    {canManage && (
                      <td className="px-4 py-3 text-right space-x-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(sec.id);
                            setEditCode(sec.code);
                            setEditName(sec.name);
                          }}
                          className="text-sm font-medium text-[#1F5AA6] hover:underline cursor-pointer"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(sec)}
                          className="text-sm font-medium text-[#5B6675] hover:underline cursor-pointer"
                        >
                          {sec.is_active ? "Deactivate" : "Activate"}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(sec)}
                          className="text-sm font-medium text-[#B42318] hover:underline cursor-pointer"
                        >
                          Delete
                        </button>
                      </td>
                    )}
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
