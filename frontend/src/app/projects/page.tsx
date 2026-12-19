"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, Check, FolderPlus, Pencil, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BouncingDots } from "@/components/BouncingDots";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { ProjectItem, ProjectStatus, SectionItem } from "@/lib/types";

export default function ProjectsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("projects.manage");

  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [filterSection, setFilterSection] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form
  const [sectionId, setSectionId] = useState("");
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [status, setStatus] = useState<ProjectStatus>("active");
  const [description, setDescription] = useState("");

  // Edit form state
  const [editingProject, setEditingProject] = useState<ProjectItem | null>(null);
  const [editSectionId, setEditSectionId] = useState("");
  const [editCode, setEditCode] = useState("");
  const [editName, setEditName] = useState("");
  const [editReference, setEditReference] = useState("");
  const [editStatus, setEditStatus] = useState<ProjectStatus>("active");
  const [editDescription, setEditDescription] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [projData, secData] = await Promise.all([
        apiFetch<ProjectItem[]>(filterSection ? `/projects?section_id=${filterSection}` : "/projects"),
        apiFetch<SectionItem[]>("/sections?active_only=true"),
      ]);
      setProjects(projData);
      setSections(secData);
      if (!sectionId && secData.length === 1) {
        setSectionId(secData[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load projects.");
    } finally {
      setLoading(false);
    }
  }, [filterSection, sectionId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!sectionId) {
      setError("Please select the section this project belongs to.");
      return;
    }
    const cleanCode = code.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (cleanCode.length < 2 || cleanCode.length > 8) {
      setError("Project code must be 2 to 8 letters or digits (no underscores or hyphens).");
      return;
    }
    try {
      await apiFetch("/projects", {
        method: "POST",
        body: JSON.stringify({
          section_id: sectionId,
          code: cleanCode,
          name,
          reference_number: referenceNumber || null,
          status,
          description: description || null,
        }),
      });
      setCode("");
      setName("");
      setReferenceNumber("");
      setDescription("");
      setNotice("Project registered.");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create project.");
    }
  }

  function startEditing(p: ProjectItem) {
    setEditingProject(p);
    setEditSectionId(p.section_id);
    setEditCode(p.code);
    setEditName(p.name);
    setEditReference(p.reference_number || "");
    setEditStatus(p.status);
    setEditDescription(p.description || "");
    setError(null);
    setNotice(null);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingProject) return;
    setError(null);
    setNotice(null);
    const cleanCode = editCode.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (cleanCode.length < 2 || cleanCode.length > 8) {
      setError("Project code must be 2 to 8 letters or digits (no underscores or hyphens).");
      return;
    }
    try {
      const payload: Record<string, unknown> = {
        name: editName,
        reference_number: editReference.trim() || null,
        status: editStatus,
        description: editDescription.trim() || null,
      };
      if (editingProject.document_count === 0) {
        payload.section_id = editSectionId;
        payload.code = cleanCode;
      }
      await apiFetch(`/projects/${editingProject.id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setEditingProject(null);
      setNotice("Project updated.");
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update project.");
    }
  }

  async function handleToggleStatus(project: ProjectItem) {
    setError(null);
    setNotice(null);
    const nextStatus: ProjectStatus = project.status === "active" ? "completed" : "active";
    try {
      await apiFetch(`/projects/${project.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update project status.");
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <h1 className="text-[24px] leading-[32px] font-semibold text-[#16202E]">Projects</h1>
            <p className="text-[15px] leading-[24px] text-[#5A6677] mt-1">
              Every project is strictly assigned under one parent section (for example, Adeday under Engineering) so archive file names remain clear.
            </p>
          </div>
          <div>
            <label
              htmlFor="proj-filter-sec"
              className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
            >
              Filter by Section
            </label>
            <select
              id="proj-filter-sec"
              value={filterSection}
              onChange={(e) => setFilterSection(e.target.value)}
              className="h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] bg-[#FFFFFF] text-[15px]"
            >
              <option value="">All Accessible Sections</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-[12px] bg-[#FDE8E6] border border-[#F5C2BD] px-4 py-3 text-[15px] text-[#B42318]">
            <AlertCircle className="w-[18px] h-[18px] shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="rounded-[12px] bg-[#E3F4EA] border border-[#B7E1C8] px-4 py-3 text-[15px] text-[#146C43]">
            {notice}
          </div>
        )}

        {/* Edit Project Card */}
        {canManage && editingProject && (
          <form onSubmit={handleSaveEdit} className="cdadms-card border-[#1D5FD1] space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[18px] leading-[28px] font-semibold text-[#16202E]">
                Edit Project: {editingProject.name}
              </h2>
              <button
                type="button"
                onClick={() => setEditingProject(null)}
                className="inline-flex items-center gap-1.5 h-[36px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[13px] font-medium text-[#5A6677] cursor-pointer"
              >
                <X className="w-[18px] h-[18px]" />
                <span>Cancel</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div>
                <label
                  htmlFor="edit-proj-sec"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Parent Section (Required)
                </label>
                <select
                  id="edit-proj-sec"
                  required
                  disabled={editingProject.document_count > 0}
                  value={editSectionId}
                  onChange={(e) => setEditSectionId(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] disabled:bg-[#F4F6F8] disabled:text-[#5A6677]"
                >
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="edit-proj-code"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Project Code (2–8 chars)
                </label>
                <input
                  id="edit-proj-code"
                  type="text"
                  required
                  minLength={2}
                  maxLength={8}
                  disabled={editingProject.document_count > 0}
                  value={editCode}
                  onChange={(e) =>
                    setEditCode(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8))
                  }
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] font-mono text-[15px] bg-[#FFFFFF] disabled:bg-[#F4F6F8] disabled:text-[#5A6677]"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-proj-name"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Project Name
                </label>
                <input
                  id="edit-proj-name"
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-proj-ref"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Reference Number
                </label>
                <input
                  id="edit-proj-ref"
                  type="text"
                  value={editReference}
                  onChange={(e) => setEditReference(e.target.value)}
                  placeholder="Optional"
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <div>
                <label
                  htmlFor="edit-proj-status"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Project Status
                </label>
                <select
                  id="edit-proj-status"
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as ProjectStatus)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                >
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </div>

            {editingProject.document_count > 0 && (
              <p className="text-[13px] text-[#8A5300]">
                Section and Project Code are locked because {editingProject.document_count} document(s) already reference this project.
              </p>
            )}

            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex-1 min-w-60">
                <label
                  htmlFor="edit-proj-desc"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Description
                </label>
                <input
                  id="edit-proj-desc"
                  type="text"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] text-[#FFFFFF] text-[15px] font-medium cursor-pointer"
              >
                <Check className="w-[18px] h-[18px]" />
                <span>Save Changes</span>
              </button>
            </div>
          </form>
        )}

        {/* Register Project Card */}
        {canManage && !editingProject && (
          <form onSubmit={handleCreate} className="cdadms-card space-y-4">
            <h2 className="text-[18px] leading-[28px] font-semibold text-[#16202E]">
              Register Project
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <div>
                <label
                  htmlFor="proj-sec"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Parent Section (Required)
                </label>
                <select
                  id="proj-sec"
                  required
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                >
                  <option value="">Select section...</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="proj-code"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Project Code (2–8 chars)
                </label>
                <input
                  id="proj-code"
                  type="text"
                  required
                  minLength={2}
                  maxLength={8}
                  placeholder="e.g. ADE, AWE"
                  value={code}
                  onChange={(e) =>
                    setCode(e.target.value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8))
                  }
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] font-mono text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <div>
                <label
                  htmlFor="proj-name"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Project Name
                </label>
                <input
                  id="proj-name"
                  type="text"
                  required
                  placeholder="Project Name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <div>
                <label
                  htmlFor="proj-ref"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Reference Number
                </label>
                <input
                  id="proj-ref"
                  type="text"
                  placeholder="e.g. PRJ-2010-04"
                  value={referenceNumber}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <div>
                <label
                  htmlFor="proj-status"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Project Status
                </label>
                <select
                  id="proj-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                >
                  <option value="active">Active</option>
                  <option value="completed">Completed</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="flex-1 min-w-60">
                <label
                  htmlFor="proj-desc"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Description
                </label>
                <input
                  id="proj-desc"
                  type="text"
                  placeholder="Optional description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] text-[#FFFFFF] text-[15px] font-medium cursor-pointer"
              >
                <FolderPlus className="w-[18px] h-[18px]" />
                <span>Create Project</span>
              </button>
            </div>
          </form>
        )}

        <div className="bg-[#FFFFFF] rounded-[12px] border border-[#E3E8EF] shadow-[0_1px_3px_rgba(16,32,46,0.08)] overflow-x-auto">
          <table className="w-full text-left text-[15px] leading-[24px]">
            <thead className="bg-[#F4F6F8] border-b border-[#E3E8EF] text-[13px] leading-[18px] text-[#5A6677]">
              <tr className="h-[44px]">
                <th className="px-4 font-medium">Code</th>
                <th className="px-4 font-medium">Reference</th>
                <th className="px-4 font-medium">Project Name</th>
                <th className="px-4 font-medium">Section</th>
                <th className="px-4 font-medium">Status</th>
                {canManage && <th className="px-4 font-medium text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8EF]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center">
                    <BouncingDots label="Loading projects..." />
                  </td>
                </tr>
              ) : projects.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#5A6677]">
                    <div className="space-y-2">
                      <BrandEmptyMark />
                      <div>No projects found for the selected filter.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                projects.map((p) => (
                  <tr key={p.id} className="h-[52px] hover:bg-[#F8FAFC]">
                    <td className="px-4 py-2 font-mono text-[13px] font-semibold text-[#1D5FD1] tabular-nums">
                      {p.code}
                    </td>
                    <td className="px-4 py-2 font-mono text-[13px] text-[#5A6677] tabular-nums">
                      {p.reference_number || "—"}
                    </td>
                    <td className="px-4 py-2">
                      <div className="font-medium text-[#16202E]">{p.name}</div>
                      {p.description && (
                        <div className="text-[13px] leading-[18px] text-[#5A6677]">
                          {p.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2 text-[#16202E]">
                      {p.section_name}{" "}
                      <span className="text-[13px] text-[#5A6677]">({p.section_code})</span>
                    </td>
                    <td className="px-4 py-2">
                      <StatusBadge
                        label={p.status === "active" ? "Active" : "Completed"}
                        tone={p.status === "active" ? "success" : "neutral"}
                      />
                    </td>
                    {canManage && (
                      <td className="px-4 py-2 text-right whitespace-nowrap space-x-3">
                        <button
                          type="button"
                          onClick={() => startEditing(p)}
                          className="inline-flex items-center gap-1 text-[14px] font-medium text-[#1D5FD1] hover:text-[#174DAB] cursor-pointer"
                        >
                          <Pencil className="w-[16px] h-[16px]" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(p)}
                          className="text-[14px] font-medium text-[#5A6677] hover:text-[#16202E] cursor-pointer"
                        >
                          Mark {p.status === "active" ? "Completed" : "Active"}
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
