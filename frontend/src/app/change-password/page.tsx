"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { PasswordInput } from "@/components/PasswordInput";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";

export default function ChangePasswordPage() {
  const { refreshUser } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match.");
      return;
    }

    setSaving(true);
    try {
      await apiFetch("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      await refreshUser();
      setSuccess("Password updated successfully.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="max-w-lg cdadms-card">
        <h1 className="text-[24px] leading-[32px] font-semibold text-[#16202E]">
          Change Password
        </h1>
        <p className="text-[15px] leading-[24px] text-[#5A6677] mt-1">
          Optional: update your account password whenever you wish.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {error && (
            <div className="rounded-[8px] bg-[#FDE8E6] border border-[#F5C2BD] px-3 py-2 text-[15px] text-[#B42318]">
              {error}
            </div>
          )}
          {success && (
            <div className="rounded-[8px] bg-[#E3F4EA] border border-[#B7E1C8] px-3 py-2 text-[15px] text-[#146C43]">
              {success}
            </div>
          )}

          <PasswordInput
            id="current-pw"
            label="Current Password"
            required
            autoComplete="current-password"
            value={currentPassword}
            onChange={setCurrentPassword}
          />

          <PasswordInput
            id="new-pw"
            label="New Password (minimum 8 characters, letters and numbers)"
            required
            minLength={8}
            autoComplete="new-password"
            value={newPassword}
            onChange={setNewPassword}
          />

          <PasswordInput
            id="confirm-pw"
            label="Confirm New Password"
            required
            minLength={8}
            autoComplete="new-password"
            value={confirmPassword}
            onChange={setConfirmPassword}
          />

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] disabled:opacity-60 text-[#FFFFFF] text-[15px] font-medium cursor-pointer"
            >
              {saving ? "Updating..." : "Update Password"}
            </button>
            <Link
              href="/"
              className="inline-flex items-center h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E]"
            >
              Skip / Back
            </Link>
          </div>
        </form>
      </div>
    </AppShell>
  );
}
