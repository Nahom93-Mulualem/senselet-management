import React from "react";

export function BrandEmptyMark({ className = "w-12 h-12" }: { className?: string }) {
  return (
    <img
      src="/brand/senselet-emblem.png"
      alt=""
      aria-hidden="true"
      className={`${className} object-contain opacity-10 mx-auto select-none pointer-events-none`}
    />
  );
}
