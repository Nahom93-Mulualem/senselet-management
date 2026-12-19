"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Archive,
  BarChart3,
  Building2,
  ChevronDown,
  ClipboardList,
  FolderKanban,
  HardDriveDownload,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  ScanText,
  Search,
  Tags,
  Upload,
  User,
  Users,
  X,
} from "lucide-react";
import { BouncingDots } from "@/components/BouncingDots";
import { useAuth } from "@/lib/auth-context";
import type { AuthenticatedUser } from "@/lib/types";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
}

export function AppShell({
  children,
  previewUser,
}: {
  children: React.ReactNode;
  previewUser?: AuthenticatedUser;
}) {
  const auth = useAuth();
  const user = previewUser ?? auth.user;
  const loading = previewUser ? false : auth.loading;
  const logout = previewUser ? async () => {} : auth.logout;
  const hasPermission = previewUser
    ? (code: string) => previewUser.permissions.includes(code)
    : auth.hasPermission;
  const hasAnyPermission = previewUser
    ? (...codes: string[]) => codes.some((c) => previewUser.permissions.includes(c))
    : auth.hasAnyPermission;
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F4F6F8]">
        <BouncingDots label="Loading CDADMS workspace..." />
      </div>
    );
  }

  const navItems: NavItem[] = [
    { label: "Dashboard", href: "/", icon: LayoutDashboard, visible: true },
    {
      label: "Archive",
      href: "/documents",
      icon: Archive,
      visible:
        hasAnyPermission("documents.view_all", "documents.view_section") ||
        user.roles.length > 0,
    },
    {
      label: "Search",
      href: "/search",
      icon: Search,
      visible:
        hasAnyPermission("documents.view_all", "documents.view_section") ||
        user.roles.length > 0,
    },
    {
      label: "Upload",
      href: "/documents/upload",
      icon: Upload,
      visible: hasPermission("documents.upload"),
    },
    {
      label: "OCR Queue",
      href: "/ocr",
      icon: ScanText,
      visible: hasAnyPermission("ocr.run", "ocr.verify"),
    },
    {
      label: "Reports",
      href: "/reports",
      icon: BarChart3,
      visible: hasAnyPermission("reports.org", "reports.section"),
    },
    {
      label: "Sections",
      href: "/sections",
      icon: Building2,
      visible: hasAnyPermission("sections.view", "sections.manage"),
    },
    {
      label: "Projects",
      href: "/projects",
      icon: FolderKanban,
      visible: hasAnyPermission("projects.view", "projects.manage"),
    },
    {
      label: "Users & RBAC",
      href: "/admin/users",
      icon: Users,
      visible: hasAnyPermission("users.manage", "roles.manage"),
    },
    {
      label: "Years & Types",
      href: "/admin/metadata",
      icon: Tags,
      visible: hasAnyPermission("years.manage", "document_types.manage", "sections.view"),
    },
    {
      label: "Audit Logs",
      href: "/admin/audit-logs",
      icon: ClipboardList,
      visible: hasPermission("audit.view"),
    },
    {
      label: "Backups",
      href: "/admin/backups",
      icon: HardDriveDownload,
      visible: hasPermission("backups.manage"),
    },
  ].filter((item) => item.visible);

  function handleTopSearch(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = searchQuery.trim();
    router.push(trimmed ? `/documents?q=${encodeURIComponent(trimmed)}` : "/documents");
  }

  const renderSidebarContent = (collapsed: boolean) => (
    <div
      className={`flex flex-col h-full bg-[#0F2A43] text-[#C7D5E3] ${
        collapsed ? "w-[72px]" : "w-[240px]"
      }`}
    >
      <div className={`py-4 border-b border-white/10 ${collapsed ? "px-3 flex justify-center" : "px-4"}`}>
        <Link
          href="/"
          onClick={() => setMobileOpen(false)}
          aria-label="Senselet Construction P.L.C. Dashboard"
          title="Senselet Construction P.L.C. — Dashboard"
          className={`flex items-center h-[36px] rounded-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1] ${
            collapsed ? "justify-center w-[36px]" : "gap-2.5"
          }`}
        >
          <img
            src="/brand/senselet-emblem.png"
            alt="Senselet Construction P.L.C."
            className="h-[36px] w-[36px] object-contain shrink-0"
          />
          {!collapsed && (
            <div className="min-w-0 leading-tight">
              <div className="text-[14px] font-semibold text-[#FFFFFF] truncate">
                Senselet Construction
              </div>
              <div className="text-[12px] text-[#C7D5E3] truncate">
                CDADMS Archive
              </div>
            </div>
          )}
        </Link>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Primary Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === "/"
              ? pathname === "/"
              : pathname === item.href ||
                (item.href === "/documents" &&
                  (pathname === "/preview/archive" ||
                    (pathname.startsWith("/documents/") &&
                      pathname !== "/documents/upload")));
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              title={collapsed ? item.label : undefined}
              aria-label={collapsed ? item.label : undefined}
              className={`flex items-center h-[40px] rounded-[8px] text-[15px] leading-[24px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1] ${
                collapsed ? "justify-center px-0" : "gap-3 px-3"
              } ${
                active
                  ? "bg-[#1C4268] text-[#FFFFFF]"
                  : "text-[#C7D5E3] hover:bg-[#1C4268]/60 hover:text-[#FFFFFF]"
              }`}
            >
              <Icon className="w-[18px] h-[18px] shrink-0" />
              {!collapsed && <span>{item.label}</span>}
            </Link>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/10 space-y-2 text-[13px] leading-[18px] text-[#C7D5E3]">
        {!collapsed && (
          <div className="px-1">
            <div className="font-medium text-[#FFFFFF]">Offline LAN Archive</div>
            <div className="mt-0.5 tabular-nums">2001–2019+ E.C.</div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setSidebarCollapsed((prev) => !prev)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={`hidden lg:flex items-center h-[36px] w-full rounded-[8px] text-[13px] font-medium text-[#C7D5E3] hover:bg-[#1C4268]/60 hover:text-[#FFFFFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1] cursor-pointer ${
            collapsed ? "justify-center px-0" : "gap-2 px-2"
          }`}
        >
          {collapsed ? (
            <PanelLeftOpen className="w-[18px] h-[18px] shrink-0" />
          ) : (
            <>
              <PanelLeftClose className="w-[18px] h-[18px] shrink-0" />
              <span>Collapse sidebar</span>
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F4F6F8] text-[#16202E]">
      <aside className={`hidden lg:block shrink-0 ${sidebarCollapsed ? "w-[72px]" : "w-[240px]"}`}>
        {renderSidebarContent(sidebarCollapsed)}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-[240px] h-full">{renderSidebarContent(false)}</div>
          <div className="flex-1 bg-[#16202E]/40 p-4">
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] bg-[#FFFFFF] border border-[#E3E8EF] text-[15px] font-medium text-[#16202E] cursor-pointer"
            >
              <X className="w-[18px] h-[18px]" />
              <span>Close</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-[64px] bg-[#FFFFFF] border-b border-[#E3E8EF] px-4 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-[540px]">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden inline-flex items-center gap-2 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] font-medium text-[#16202E] cursor-pointer shrink-0"
            >
              <Menu className="w-[18px] h-[18px]" />
              <span>Menu</span>
            </button>

            <form onSubmit={handleTopSearch} className="flex items-center gap-2 flex-1">
              <label htmlFor="top-archive-search" className="sr-only">
                Search archive documents
              </label>
              <div className="relative flex-1">
                <Search className="w-[18px] h-[18px] text-[#5A6677] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="top-archive-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search title, Document ID, or reference..."
                  className="w-full h-[40px] pl-10 pr-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] text-[15px] leading-[24px] text-[#16202E] placeholder:text-[#5A6677] focus:outline-none focus:ring-2 focus:ring-[#1D5FD1]/25 focus:border-[#1D5FD1]"
                />
              </div>
              <button
                type="submit"
                className="inline-flex items-center gap-2 h-[40px] px-4 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer shrink-0"
              >
                <Search className="w-[18px] h-[18px] text-[#5A6677]" />
                <span>Search</span>
              </button>
            </form>
          </div>

          {/* User menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              className="inline-flex items-center gap-2 h-[40px] px-3 rounded-[8px] border border-[#E3E8EF] bg-[#FFFFFF] hover:bg-[#F4F6F8] text-[15px] font-medium text-[#16202E] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1D5FD1]/35 cursor-pointer"
            >
              <User className="w-[18px] h-[18px] text-[#5A6677]" />
              <span className="hidden sm:inline">{user.full_name}</span>
              <span className="hidden md:inline text-[13px] leading-[18px] font-normal text-[#5A6677]">
                ({user.roles[0] || "User"})
              </span>
              <ChevronDown className="w-[18px] h-[18px] text-[#5A6677]" />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-[#FFFFFF] border border-[#E3E8EF] rounded-[12px] shadow-[0_1px_3px_rgba(16,32,46,0.08)] p-2 z-40 space-y-1">
                <div className="px-3 py-2 border-b border-[#E3E8EF]">
                  <div className="text-[15px] font-medium text-[#16202E] truncate">
                    {user.full_name}
                  </div>
                  <div className="text-[13px] leading-[18px] text-[#5A6677] truncate">
                    {user.roles.join(", ") || "No role"}
                  </div>
                </div>
                <Link
                  href="/change-password"
                  onClick={() => setUserMenuOpen(false)}
                  className="flex items-center gap-2 h-[40px] px-3 rounded-[8px] text-[15px] text-[#16202E] hover:bg-[#F4F6F8]"
                >
                  <KeyRound className="w-[18px] h-[18px] text-[#5A6677]" />
                  <span>Change Password</span>
                </Link>
                <button
                  type="button"
                  onClick={() => {
                    setUserMenuOpen(false);
                    logout();
                  }}
                  className="w-full flex items-center gap-2 h-[40px] px-3 rounded-[8px] text-[15px] text-[#B42318] hover:bg-[#FDE8E6] cursor-pointer text-left"
                >
                  <LogOut className="w-[18px] h-[18px]" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-[1200px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
