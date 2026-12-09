"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Menu, Plus, Sparkles, Terminal, X } from "lucide-react";
import { Button, buttonVariants } from "~/components/ui/button";
import { cn } from "~/lib/utils";

interface TopNavbarProps {
  authenticated: boolean;
  userEmail?: string | null;
  publishedCount?: number;
  onApiClick?: () => void;
  onSignOut?: () => void;
}

export function TopNavbar({
  authenticated,
  userEmail,
  publishedCount,
  onApiClick,
  onSignOut,
}: TopNavbarProps) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const isHome = pathname === "/";
  const isDashboard = pathname.startsWith("/dashboard");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 w-full border-b transition-[background-color,border-color,box-shadow] duration-300 backdrop-blur-[18px] backdrop-saturate-150",
        scrolled
          ? "border-[var(--glass-border)] bg-[var(--glass-bg-scrolled)] shadow-[0_1px_12px_rgba(0,0,0,0.05)]"
          : "border-transparent bg-[var(--glass-bg)]",
      )}
    >
      <div className="mx-auto flex min-h-[60px] w-full max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6 lg:grid lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-10 lg:px-10">
        {/* Left: Brand */}
        <Link
          href="/"
          className="group flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#3957ff] to-[#007aff] text-white shadow-sm transition-transform duration-200 group-hover:scale-105">
            <Sparkles className="size-4" />
          </span>
          <span className="truncate text-[15px] font-semibold tracking-tight">
            Skill Inventory
          </span>
          <span className="hidden rounded-full border border-black/8 bg-black/[0.04] px-2 py-0.5 text-[11px] font-medium text-muted-foreground sm:inline-flex dark:border-white/10 dark:bg-white/[0.06]">
            Hub
          </span>
        </Link>

        {/* Center: Primary Navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden items-center gap-1 md:flex lg:gap-2"
        >
          <Link
            href="/"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 px-3 text-sm font-medium tracking-[-0.01em] transition-colors",
              isHome
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <span>Skills</span>
            {typeof publishedCount === "number" && (
              <span className="rounded-full bg-emerald-500/12 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-emerald-700 dark:text-emerald-300">
                {publishedCount}
              </span>
            )}
          </Link>
          <Link
            href="/dashboard"
            className={cn(
              "inline-flex h-9 items-center gap-1.5 px-3 text-sm font-medium tracking-[-0.01em] transition-colors",
              isDashboard
                ? "text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <LayoutDashboard className="size-3.5" />
            <span>Dashboard</span>
          </Link>

          {/* SkillHub-style blue pill + yellow accent badge */}
          {onApiClick ? (
            <button
              type="button"
              onClick={onApiClick}
              className="ml-2 inline-flex h-8 shrink-0 items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--brand-blue)_10%,transparent)] pr-2 pl-3.5 text-[13px] font-medium text-[var(--brand-blue-ink)] transition-all hover:bg-[color-mix(in_srgb,var(--brand-blue)_16%,transparent)] active:scale-[0.98]"
            >
              <Terminal className="size-3.5" />
              <span>Public API</span>
              <span className="inline-flex items-center rounded-full bg-[var(--brand-yellow)] px-2 py-0.5 text-[11px] leading-none font-semibold text-black/90">
                JSON
              </span>
            </button>
          ) : (
            <Link
              href="/dashboard?tab=api"
              className="ml-2 inline-flex h-8 shrink-0 items-center gap-2 rounded-full bg-[color-mix(in_srgb,var(--brand-blue)_10%,transparent)] pr-2 pl-3.5 text-[13px] font-medium text-[var(--brand-blue-ink)] transition-all hover:bg-[color-mix(in_srgb,var(--brand-blue)_16%,transparent)] active:scale-[0.98]"
            >
              <Terminal className="size-3.5" />
              <span>Public API</span>
              <span className="inline-flex items-center rounded-full bg-[var(--brand-yellow)] px-2 py-0.5 text-[11px] leading-none font-semibold text-black/90">
                JSON
              </span>
            </Link>
          )}
        </nav>

        {/* Right: Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {authenticated && userEmail && (
            <Link
              href="/dashboard"
              className="hidden max-w-[160px] truncate text-xs text-muted-foreground transition-colors hover:text-foreground xl:inline-block"
            >
              {userEmail}
            </Link>
          )}
          <Link
            href="/dashboard?tab=publish"
            className={cn(
              buttonVariants({ size: "sm" }),
              "hidden rounded-full bg-[var(--brand-blue)] px-3.5 text-white hover:bg-[var(--brand-blue)]/90 sm:inline-flex",
            )}
          >
            <Plus className="size-3.5" />
            Publish skill
          </Link>
          {authenticated ? (
            <Button
              size="sm"
              variant="outline"
              onClick={onSignOut}
              className="rounded-full px-3.5"
            >
              Sign out
            </Button>
          ) : (
            <Link
              href="/dashboard"
              className={cn(
                buttonVariants({ size: "sm", variant: "outline" }),
                "rounded-full px-3.5",
              )}
            >
              Sign in
            </Link>
          )}
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen((prev) => !prev)}
            className="md:hidden"
          >
            {mobileOpen ? (
              <X className="size-4" />
            ) : (
              <Menu className="size-4" />
            )}
          </Button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="border-t border-[var(--glass-border)] bg-[var(--glass-bg-scrolled)] px-4 py-3 backdrop-blur-xl md:hidden">
          <div className="flex flex-col gap-1">
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className="flex h-10 items-center justify-between rounded-lg px-3 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5"
            >
              <span>Skills</span>
              {typeof publishedCount === "number" && (
                <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  {publishedCount}
                </span>
              )}
            </Link>
            <Link
              href="/dashboard"
              onClick={() => setMobileOpen(false)}
              className="flex h-10 items-center justify-between rounded-lg px-3 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/5"
            >
              <span>Dashboard</span>
            </Link>
            <Link
              href="/dashboard?tab=api"
              onClick={() => setMobileOpen(false)}
              className="flex h-10 items-center justify-between rounded-lg px-3 text-sm font-medium text-[var(--brand-blue-ink)] hover:bg-[color-mix(in_srgb,var(--brand-blue)_8%,transparent)]"
            >
              <span>Public API</span>
              <span className="rounded-full bg-[var(--brand-yellow)] px-2 py-0.5 text-[11px] font-semibold text-black/90">
                JSON
              </span>
            </Link>
            <Link
              href="/dashboard?tab=publish"
              onClick={() => setMobileOpen(false)}
              className={cn(
                buttonVariants({ size: "sm" }),
                "mt-2 w-full rounded-full bg-[var(--brand-blue)] text-white hover:bg-[var(--brand-blue)]/90 sm:hidden",
              )}
            >
              <Plus className="size-3.5" />
              Publish skill
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
