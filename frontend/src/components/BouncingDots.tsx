"use client";

import React from "react";

export function BouncingDots({
  label,
  className = "text-[#1D5FD1]",
}: {
  label?: string;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} role="status" aria-live="polite">
      <span className="inline-flex items-center gap-1" aria-hidden="true">
        <span className="cdadms-dot" />
        <span className="cdadms-dot" />
        <span className="cdadms-dot" />
      </span>
      {label && <span className="text-[14px] text-[#5A6677]">{label}</span>}
    </span>
  );
}
