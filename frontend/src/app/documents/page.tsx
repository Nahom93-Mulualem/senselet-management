"use client";

import React, { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { ArchiveView } from "@/components/ArchiveView";

export default function DocumentsPage() {
  return (
    <AppShell>
      <Suspense
        fallback={
          <div className="text-[15px] leading-[24px] text-[#5A6677]">
            Loading archive...
          </div>
        }
      >
        <ArchiveView />
      </Suspense>
    </AppShell>
  );
}
