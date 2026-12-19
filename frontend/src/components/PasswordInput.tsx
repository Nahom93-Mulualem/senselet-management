"use client";

import React, { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

interface PasswordInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  minLength?: number;
  autoComplete?: string;
}

export function PasswordInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  required = false,
  minLength,
  autoComplete,
}: PasswordInputProps) {
  const [visible, setVisible] = useState(false);

  return (
    <div>
      <label
        htmlFor={id}
        className="block text-[13px] leading-[18px] font-medium text-[#16202E] mb-1.5"
      >
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type={visible ? "text" : "password"}
          required={required}
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="flex-1 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] placeholder:text-[#5A6677] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? `Hide ${label}` : `Show ${label}`}
          className="inline-flex items-center gap-1.5 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[13px] leading-[18px] font-medium text-[#16202E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer shrink-0"
        >
          {visible ? (
            <>
              <EyeOff className="w-[18px] h-[18px] text-[#5A6677]" />
              <span>Hide</span>
            </>
          ) : (
            <>
              <Eye className="w-[18px] h-[18px] text-[#5A6677]" />
              <span>Show</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
