"use client";

import React, { useCallback, useEffect, useState } from "react";
import { ShieldCheck, UserPlus } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { BrandEmptyMark } from "@/components/BrandEmptyMark";
import { PasswordInput } from "@/components/PasswordInput";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { PermissionItem, RoleItem, SectionItem, UserItem } from "@/lib/types";

export default function UsersAndRbacPage() {
  const { hasPermission } = useAuth();
  const canManageUsers = hasPermission("users.manage");
  const canManageRoles = hasPermission("roles.manage");

  const [users, setUsers] = useState<UserItem[]>([]);
  const [roles, setRoles] = useState<RoleItem[]>([]);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [sections, setSections] = useState<SectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [username, setUsername] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const [selectedRoles, setSelectedRoles] = useState<string[]>([]);
  const [selectedSections, setSelectedSections] = useState<string[]>([]);

  const [editingRole, setEditingRole] = useState<RoleItem | null>(null);
  const [editingPerms, setEditingPerms] = useState<string[]>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [u, r, p, s] = await Promise.all([
        canManageUsers ? apiFetch<UserItem[]>("/users") : Promise.resolve([]),
        apiFetch<RoleItem[]>("/roles"),
        apiFetch<PermissionItem[]>("/permissions"),
        apiFetch<SectionItem[]>("/sections"),
      ]);
      setUsers(u);
      setRoles(r);
      setPermissions(p);
      setSections(s);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load RBAC data.");
    } finally {
      setLoading(false);
    }
  }, [canManageUsers]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function toggleItem(list: string[], id: string, setter: (v: string[]) => void) {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  const allRolesSelected = roles.length > 0 && selectedRoles.length === roles.length;
  const allSectionsSelected = sections.length > 0 && selectedSections.length === sections.length;

  function handleToggleAllRoles() {
    setSelectedRoles(allRolesSelected ? [] : roles.map((r) => r.id));
  }

  function handleToggleAllSections() {
    setSelectedSections(allSectionsSelected ? [] : sections.map((s) => s.id));
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await apiFetch("/users", {
        method: "POST",
        body: JSON.stringify({
          username,
          full_name: fullName,
          email: email || null,
          password,
          role_ids: selectedRoles,
          section_ids: selectedSections,
          must_change_password: mustChangePassword,
        }),
      });
      setUsername("");
      setFullName("");
      setEmail("");
      setPassword("");
      setMustChangePassword(false);
      setSelectedRoles([]);
      setSelectedSections([]);
      setSuccess("User account created.");
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create user.");
    }
  }

  async function handleToggleUserActive(user: UserItem) {
    setError(null);
    try {
      await apiFetch(`/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ is_active: !user.is_active }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update user status.");
    }
  }

  async function handleSaveRolePermissions() {
    if (!editingRole) return;
    setError(null);
    setSuccess(null);
    try {
      await apiFetch(`/roles/${editingRole.id}/permissions`, {
        method: "PUT",
        body: JSON.stringify({ permission_codes: editingPerms }),
      });
      setSuccess(`Updated permissions for role '${editingRole.name}'.`);
      setEditingRole(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update role permissions.");
    }
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <h1 className="text-[24px] leading-[32px] font-semibold text-[#16202E]">
            Users, Roles &amp; Permissions
          </h1>
          <p className="text-[15px] leading-[24px] text-[#5A6677] mt-1">
            Manage user accounts, section assignments, and configurable RBAC permissions.
          </p>
        </div>

        {error && (
          <div className="rounded-[12px] bg-[#FDE8E6] border border-[#F5C2BD] px-4 py-3 text-[15px] text-[#B42318]">
            {error}
          </div>
        )}
        {success && (
          <div className="rounded-[12px] bg-[#E3F4EA] border border-[#B7E1C8] px-4 py-3 text-[15px] text-[#146C43]">
            {success}
          </div>
        )}

        {canManageUsers && (
          <form onSubmit={handleCreateUser} className="cdadms-card space-y-5">
            <h2 className="text-[18px] leading-[28px] font-semibold text-[#16202E]">
              Create User Account
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label
                  htmlFor="usr-username"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Username
                </label>
                <input
                  id="usr-username"
                  type="text"
                  required
                  placeholder="e.g. a.kebede"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                />
              </div>
              <div>
                <label
                  htmlFor="usr-fullname"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Full Name
                </label>
                <input
                  id="usr-fullname"
                  type="text"
                  required
                  placeholder="Full Name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                />
              </div>
              <div>
                <label
                  htmlFor="usr-email"
                  className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
                >
                  Email (Optional)
                </label>
                <input
                  id="usr-email"
                  type="email"
                  placeholder="name@company.local"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full h-[40px] px-3 border border-[#E3E8EF] rounded-[8px] text-[15px] bg-[#FFFFFF] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                />
              </div>
              <PasswordInput
                id="usr-password"
                label="Password"
                required
                minLength={8}
                placeholder="Min 8 characters"
                value={password}
                onChange={setPassword}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <div className="text-[13px] leading-[18px] font-medium text-[#16202E] mb-2">
                  Assign Roles
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 h-[36px] px-3 rounded-[8px] border border-[#1D5FD1]/40 bg-[#E8F0FD] text-[13px] font-medium text-[#1D5FD1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allRolesSelected}
                      onChange={handleToggleAllRoles}
                    />
                    <span>All Roles</span>
                  </label>
                  {roles.map((r) => (
                    <label
                      key={r.id}
                      className="inline-flex items-center gap-2 h-[36px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[13px] text-[#16202E] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedRoles.includes(r.id)}
                        onChange={() => toggleItem(selectedRoles, r.id, setSelectedRoles)}
                      />
                      <span>{r.name}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[13px] leading-[18px] font-medium text-[#16202E] mb-2">
                  Assign Sections
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex items-center gap-2 h-[36px] px-3 rounded-[8px] border border-[#1D5FD1]/40 bg-[#E8F0FD] text-[13px] font-medium text-[#1D5FD1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allSectionsSelected}
                      onChange={handleToggleAllSections}
                    />
                    <span>All Sections</span>
                  </label>
                  {sections.map((s) => (
                    <label
                      key={s.id}
                      className="inline-flex items-center gap-2 h-[36px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[13px] text-[#16202E] cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={selectedSections.includes(s.id)}
                        onChange={() => toggleItem(selectedSections, s.id, setSelectedSections)}
                      />
                      <span>{s.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <label
                htmlFor="usr-must-change"
                className="inline-flex items-center gap-2 text-[15px] text-[#5A6677] cursor-pointer"
              >
                <input
                  id="usr-must-change"
                  type="checkbox"
                  checked={mustChangePassword}
                  onChange={(e) => setMustChangePassword(e.target.checked)}
                />
                <span>Prompt password change on first login (optional)</span>
              </label>

              <button
                type="submit"
                className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] text-[#FFFFFF] text-[15px] font-medium cursor-pointer"
              >
                <UserPlus className="w-[18px] h-[18px]" />
                <span>Create User</span>
              </button>
            </div>
          </form>
        )}

        {canManageUsers && (
          <div className="bg-[#FFFFFF] rounded-[12px] border border-[#E3E8EF] shadow-[0_1px_3px_rgba(16,32,46,0.08)] overflow-x-auto">
            <div className="px-6 py-4 border-b border-[#E3E8EF] font-semibold text-[18px] leading-[28px] text-[#16202E]">
              User Accounts ({users.length})
            </div>
            <table className="w-full text-left text-[15px] leading-[24px]">
              <thead className="bg-[#F4F6F8] border-b border-[#E3E8EF] text-[13px] leading-[18px] text-[#5A6677]">
                <tr className="h-[44px]">
                  <th className="px-4 font-medium">User</th>
                  <th className="px-4 font-medium">Roles</th>
                  <th className="px-4 font-medium">Sections</th>
                  <th className="px-4 font-medium">Status</th>
                  <th className="px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8EF]">
                {loading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[#5A6677]">
                      Loading users...
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[#5A6677]">
                      <div className="space-y-2">
                        <BrandEmptyMark />
                        <div>No user accounts found.</div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="h-[52px] hover:bg-[#F8FAFC]">
                      <td className="px-4 py-2">
                        <div className="font-medium text-[#16202E]">{u.full_name}</div>
                        <div className="text-[13px] leading-[18px] text-[#5A6677]">
                          @{u.username} {u.email ? `· ${u.email}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-2">
                        <div className="flex flex-wrap gap-1">
                          {u.roles.map((r) => (
                            <span
                              key={r.id}
                              className="px-2 py-0.5 rounded-[8px] bg-[#F4F6F8] border border-[#E3E8EF] text-[#16202E] text-[13px]"
                            >
                              {r.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-2 text-[#5A6677]">
                        {u.sections.length > 0 ? u.sections.map((s) => s.code).join(", ") : "—"}
                      </td>
                      <td className="px-4 py-2">
                        <StatusBadge
                          label={u.is_active ? "Active" : "Deactivated"}
                          tone={u.is_active ? "success" : "danger"}
                        />
                      </td>
                      <td className="px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleUserActive(u)}
                          className="text-[15px] font-medium text-[#1D5FD1] hover:text-[#174DAB] cursor-pointer"
                        >
                          {u.is_active ? "Deactivate" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        <div className="cdadms-card space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-[18px] h-[18px] text-[#1D5FD1]" />
            <h2 className="text-[18px] leading-[28px] font-semibold text-[#16202E]">
              Configurable Role Permissions
            </h2>
          </div>
          <p className="text-[15px] leading-[24px] text-[#5A6677]">
            IT Admin privileges remain separated from restricted document content by default.
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {roles.map((role) => (
              <div
                key={role.id}
                className="border border-[#E3E8EF] rounded-[12px] p-4 flex flex-col justify-between bg-[#FFFFFF]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-[15px] text-[#16202E]">{role.name}</h3>
                    <span className="text-[13px] text-[#5A6677] tabular-nums">
                      {role.permissions.length} permissions
                    </span>
                  </div>
                  <p className="text-[13px] leading-[18px] text-[#5A6677] mt-1">
                    {role.description}
                  </p>
                </div>
                {canManageRoles && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingRole(role);
                      setEditingPerms(role.permissions);
                    }}
                    className="mt-3 text-left text-[15px] font-medium text-[#1D5FD1] hover:text-[#174DAB] cursor-pointer"
                  >
                    Configure Permissions
                  </button>
                )}
              </div>
            ))}
          </div>

          {editingRole && (
            <div className="mt-4 border-t border-[#E3E8EF] pt-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-[16px] font-semibold text-[#16202E]">
                  Editing Permissions: {editingRole.name}
                </h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingRole(null)}
                    className="h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] font-medium cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveRolePermissions}
                    className="h-[40px] px-4 rounded-[8px] border border-[#1D5FD1] bg-[#E8F0FD] text-[#1D5FD1] text-[15px] font-medium cursor-pointer"
                  >
                    Save Role Permissions
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {permissions.map((perm) => (
                  <label
                    key={perm.id}
                    className="flex items-start gap-2 p-3 rounded-[8px] border border-[#E3E8EF] text-[13px] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={editingPerms.includes(perm.code)}
                      onChange={() => toggleItem(editingPerms, perm.code, setEditingPerms)}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-medium text-[#16202E]">{perm.name}</div>
                      <div className="font-mono text-[12px] text-[#5A6677]">{perm.code}</div>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
