"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  Eye,
  EyeOff,
  LogIn,
  WifiOff,
} from "lucide-react";
import { BouncingDots } from "@/components/BouncingDots";
import { ApiError, apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AuthenticatedUser } from "@/lib/types";

const COPY = {
  companyName: "Senselet Construction P.L.C.",
  systemLine: "Company Digital Archive & Document Management",
  title: "Sign in",
  subtitle: "Access your organization's digital archive.",
  usernameLabel: "Username",
  usernamePlaceholder: "Enter your username",
  usernameRequired: "Please enter your username.",
  passwordLabel: "Password",
  passwordPlaceholder: "Enter your password",
  passwordRequired: "Please enter your password.",
  show: "Show",
  hide: "Hide",
  capsLock: "Caps Lock is on.",
  invalidCredentials: "Invalid username or password. Please try again.",
  serverUnavailable: "Unable to reach the sign-in service. Please try again.",
  signIn: "Sign in",
  signingIn: "Signing in",
  offlineNotice: "Offline local network",
  needAccess: "Need access? Contact the IT office.",
};

export default function LoginPage() {
  const { refreshUser } = useAuth();
  const router = useRouter();
  const usernameRef = useRef<HTMLInputElement | null>(null);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const t = COPY;

  useEffect(() => {
    document.title = "Sign in · Senselet CDADMS";
    usernameRef.current?.focus();
  }, []);

  function updateCapsLock(e: React.KeyboardEvent<HTMLInputElement>) {
    if (typeof e.getModifierState === "function") {
      setCapsLockOn(e.getModifierState("CapsLock"));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const trimmedUser = username.trim();
    let hasFieldError = false;

    if (!trimmedUser) {
      setUsernameError(t.usernameRequired);
      hasFieldError = true;
    } else {
      setUsernameError(null);
    }

    if (!password) {
      setPasswordError(t.passwordRequired);
      hasFieldError = true;
    } else {
      setPasswordError(null);
    }

    if (hasFieldError) {
      if (!trimmedUser) {
        usernameRef.current?.focus();
      }
      return;
    }

    setSubmitting(true);
    try {
      await apiFetch<AuthenticatedUser>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: trimmedUser, password }),
      });
      await refreshUser();
      router.replace("/");
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        setFormError(t.invalidCredentials);
      } else {
        setFormError(t.serverUnavailable);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex flex-col min-[900px]:flex-row bg-[#F4F6F8]">
      {/* Left 40% navy panel above 900px / short header below 900px */}
      <aside className="relative overflow-hidden w-full min-[900px]:w-[40%] min-[900px]:min-h-screen bg-[#0F2A43] text-[#FFFFFF] px-5 py-4 sm:px-8 min-[900px]:px-10 min-[900px]:py-10 flex flex-col justify-center">
        <div className="min-[900px]:absolute min-[900px]:top-10 min-[900px]:left-10 min-[900px]:right-10 flex items-center gap-3.5 max-w-[420px] min-[900px]:max-w-none mx-auto min-[900px]:mx-0 w-full">
          <img
            src="/brand/senselet-emblem.png"
            alt="Senselet Construction P.L.C."
            className="h-[44px] w-[44px] min-[900px]:h-[64px] min-[900px]:w-[64px] object-contain shrink-0"
          />
          <div>
            <div className="text-[18px] leading-[24px] font-semibold text-[#FFFFFF]">
              {t.companyName}
            </div>
            <div className="text-[13px] leading-[18px] text-[#C7D5E3]">
              Records Office · CDADMS
            </div>
          </div>
        </div>

        <div className="hidden min-[900px]:block max-w-[380px] mx-auto w-full space-y-2.5 relative z-10">
          <h2 className="text-[20px] leading-[28px] font-semibold text-[#FFFFFF]">
            {t.systemLine}
          </h2>
          <p className="text-[14px] leading-[22px] text-[#C7D5E3]">
            Centralized offline archive for historical company records across engineering, operations, finance, and administration.
          </p>
        </div>

        <img
          src="/brand/senselet-emblem.png"
          alt=""
          aria-hidden="true"
          className="hidden min-[900px]:block pointer-events-none select-none absolute -bottom-8 -right-8 w-[240px] h-[240px] object-contain opacity-[0.06]"
        />
      </aside>

      {/* Right 60% light panel with vertically aligned 420px card and footer */}
      <div className="relative flex-1 min-[900px]:w-[60%] min-[900px]:min-h-screen bg-[#F4F6F8] flex flex-col justify-center p-4 sm:p-6 min-[900px]:p-8">
        {/* Centered white card without a strong shadow */}
        <main className="w-full max-w-[420px] mx-auto my-6">
          <div className="bg-[#FFFFFF] rounded-[12px] border border-[#E3E8EF] shadow-[0_1px_3px_rgba(16,32,46,0.08)] p-6 space-y-6">
            <div>
              <h1 className="text-[24px] leading-[32px] font-semibold text-[#16202E]">
                {t.title}
              </h1>
              <p className="text-[15px] leading-[24px] text-[#5A6677] mt-1">
                {t.subtitle}
              </p>
            </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            {formError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-[8px] bg-[#FDE8E6] border border-[#F5C2BD] px-3 py-2.5 text-[14px] leading-[20px] text-[#B42318]"
              >
                <AlertCircle className="w-[18px] h-[18px] shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="login-username"
                className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
              >
                {t.usernameLabel}
              </label>
              <input
                ref={usernameRef}
                id="login-username"
                type="text"
                autoComplete="username"
                aria-invalid={Boolean(usernameError)}
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  if (usernameError && e.target.value.trim()) {
                    setUsernameError(null);
                  }
                }}
                onKeyDown={updateCapsLock}
                onKeyUp={updateCapsLock}
                placeholder={t.usernamePlaceholder}
                className={`w-full h-[40px] px-3 rounded-[8px] border bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] placeholder:text-[#475467] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/30 focus:border-[#1D5FD1] ${
                  usernameError ? "border-[#B42318]" : "border-[#B8C2CF]"
                }`}
              />
              {usernameError && (
                <p className="mt-1.5 text-[13px] leading-[18px] text-[#B42318]">
                  {usernameError}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
              >
                {t.passwordLabel}
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  aria-invalid={Boolean(passwordError)}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError && e.target.value) {
                      setPasswordError(null);
                    }
                  }}
                  onKeyDown={updateCapsLock}
                  onKeyUp={updateCapsLock}
                  placeholder={t.passwordPlaceholder}
                  className={`w-full h-[40px] pl-3 pr-24 rounded-[8px] border bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] placeholder:text-[#475467] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/30 focus:border-[#1D5FD1] ${
                    passwordError ? "border-[#B42318]" : "border-[#B8C2CF]"
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t.hide : t.show}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 h-[30px] px-2.5 rounded-[6px] text-[13px] leading-[18px] font-medium text-[#16202E] hover:bg-[#F4F6F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="w-[18px] h-[18px] text-[#5A6677]" />
                      <span>{t.hide}</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-[18px] h-[18px] text-[#5A6677]" />
                      <span>{t.show}</span>
                    </>
                  )}
                </button>
              </div>
              {passwordError && (
                <p className="mt-1.5 text-[13px] leading-[18px] text-[#B42318]">
                  {passwordError}
                </p>
              )}

              {capsLockOn && (
                <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#FDF1DC] text-[#8A5300] text-[13px] leading-[18px] font-medium">
                  <AlertTriangle className="w-[18px] h-[18px] shrink-0" />
                  <span>{t.capsLock}</span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#1D5FD1] hover:bg-[#174DAB] disabled:opacity-80 text-[#FFFFFF] text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/40 cursor-pointer"
            >
              {submitting ? (
                <>
                  <BouncingDots className="text-[#FFFFFF]" />
                  <span>{t.signingIn}</span>
                </>
              ) : (
                <>
                  <LogIn className="w-[18px] h-[18px]" />
                  <span>{t.signIn}</span>
                </>
              )}
            </button>
          </form>
          </div>
        </main>

        {/* Footer */}
        <footer className="min-[900px]:absolute min-[900px]:bottom-6 min-[900px]:left-0 min-[900px]:right-0 mt-4 min-[900px]:mt-0 text-center space-y-1 text-[13px] leading-[18px] text-[#5A6677]">
          <div className="inline-flex items-center justify-center gap-1.5">
            <WifiOff className="w-[18px] h-[18px]" />
            <span>{t.offlineNotice}</span>
          </div>
          <div>{t.needAccess}</div>
        </footer>
      </div>
    </div>
  );
}
