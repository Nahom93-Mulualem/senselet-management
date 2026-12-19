"use client";

import React, { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { ArchiveView } from "@/components/ArchiveView";
import type { AuthenticatedUser } from "@/lib/types";

const PREVIEW_USER: AuthenticatedUser = {
  id: "preview-user",
  username: "records_preview",
  email: null,
  full_name: "Abebe Kebede (Sample)",
  is_active: true,
  must_change_password: false,
  last_login_at: null,
  roles: ["Records Officer"],
  permissions: [
    "sections.view",
    "projects.view",
    "documents.view_section",
    "documents.upload",
    "ocr.run",
    "ocr.verify",
    "reports.section",
  ],
  sections: [{ id: "sec-eng", code: "ENG", name: "Engineering" }],
};

export default function ArchiveDesignPreviewPage() {
  return (
    <AppShell previewUser={PREVIEW_USER}>
      <Suspense
        fallback={
          <div className="text-[15px] leading-[24px] text-[#5A6677]">
            Loading preview...
          </div>
        }
      >
        <ArchiveView sampleOnly />
      </Suspense>
    </AppShell>
  );
}
