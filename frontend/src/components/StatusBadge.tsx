"use client";

import React from "react";

export type StatusTone = "neutral" | "primary" | "success" | "warning" | "danger";

const TONE_CLASSES: Record<StatusTone, string> = {
  neutral: "bg-[#F4F6F8] text-[#5A6677]",
  primary: "bg-[#E8F0FD] text-[#1D5FD1]",
  success: "bg-[#E3F4EA] text-[#146C43]",
  warning: "bg-[#FDF1DC] text-[#8A5300]",
  danger: "bg-[#FDE8E6] text-[#B42318]",
};

export function StatusBadge({
  label,
  tone = "neutral",
}: {
  label: string;
  tone?: StatusTone;
}) {
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-[8px] text-[13px] leading-[18px] font-medium whitespace-nowrap ${TONE_CLASSES[tone]}`}
    >
      {label}
    </span>
  );
}

export function confidentialityTone(level: string): StatusTone {
  switch (level) {
    case "Public":
      return "success";
    case "Internal":
      return "primary";
    case "Restricted":
      return "warning";
    case "Highly Confidential":
      return "danger";
    default:
      return "neutral";
  }
}

export function ocrStatusTone(status: string | null): StatusTone {
  switch (status) {
    case "Completed":
      return "success";
    case "Pending":
    case "Processing":
      return "primary";
    case "Requires Review":
      return "warning";
    case "Failed":
      return "danger";
    default:
      return "neutral";
  }
}
