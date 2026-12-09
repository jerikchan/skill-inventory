"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Layers,
  LayoutDashboard,
  Plus,
  Terminal,
} from "lucide-react";
import { Button, buttonVariants } from "~/components/ui/button";
import { cn } from "~/lib/utils";

const emptySubscribe = () => () => undefined;

interface HeroBannerProps {
  publishedCount: number;
  featuredSkill?: {
    name: string;
    slug: string;
    status: string;
  } | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onBrowseSkills?: () => void;
}

export function HeroBanner({
  publishedCount,
  featuredSkill,
  collapsed,
  onToggleCollapse,
  onBrowseSkills,
}: HeroBannerProps) {
  const origin = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => "http://localhost:3000",
  );
  const [copied, setCopied] = useState(false);

  const targetSlug = featuredSkill?.slug ?? "code-review";
  const isLive = featuredSkill?.status === "published";
  const command = `curl -s ${origin}/api/skills/${targetSlug}`;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts; ignore silently.
    }
  }

  if (collapsed) {
    return (
      <section className="border-b border-border/60 bg-muted/20">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6 lg:px-10">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">
              Skill Inventory Hub
            </span>
            <span>·</span>
            <span className="text-emerald-700 dark:text-emerald-300">
              {publishedCount} published{" "}
              {publishedCount === 1 ? "skill" : "skills"}
            </span>
          </div>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onToggleCollapse}
            className="text-muted-foreground hover:text-foreground"
          >
            Show banner
            <ChevronDown className="size-3.5" />
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section
      id="hero-banner"
      className="relative overflow-hidden bg-gradient-to-b from-slate-50/70 via-background to-background dark:from-neutral-950/60"
    >
      {/* Ambient SkillHub-inspired glow orbs */}
      <div
        aria-hidden="true"
        className="hero-glow -top-24 -left-16 h-72 w-72 bg-[#3957ff]/30 motion-reduce:animate-none sm:h-96 sm:w-96"
      />
      <div
        aria-hidden="true"
        className="hero-glow top-4 right-0 h-64 w-64 bg-[#af52de]/25 motion-reduce:animate-none sm:h-80 sm:w-80"
      />

      <div className="relative mx-auto max-w-7xl px-4 pt-10 pb-10 sm:px-6 lg:px-10 lg:pt-14 lg:pb-12">
        <div className="grid items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(340px,0.85fr)] lg:gap-12">
          {/* Left: Slogan, CTAs & Metrics */}
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-black/8 bg-white/80 px-3 py-1 text-xs font-medium text-foreground shadow-xs backdrop-blur-md dark:border-white/10 dark:bg-white/5">
              <span className="size-2 rounded-full bg-[var(--brand-yellow)] ring-2 ring-[var(--brand-yellow)]/30" />
              <span className="tracking-wide uppercase">
                Internal Skills Hub
              </span>
              <span className="text-muted-foreground">·</span>
              <span className="text-muted-foreground">Markdown & JSON</span>
            </div>

            <div className="space-y-3">
              <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl lg:text-[42px] lg:leading-[1.15]">
                Discover and reuse team{" "}
                <span className="bg-gradient-to-r from-[#3957ff] to-[#007aff] bg-clip-text text-transparent">
                  AI skills
                </span>
              </h1>
              <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
                Browse published team instructions ready for your agents, or
                head to the Dashboard to author drafts, manage releases, and
                publish new skills.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/dashboard?tab=publish"
                className={cn(
                  buttonVariants({ size: "lg" }),
                  "rounded-full bg-[var(--brand-blue)] px-5 text-white shadow-sm hover:bg-[var(--brand-blue)]/90",
                )}
              >
                <Plus className="size-4" />
                Publish skill
              </Link>
              <Link
                href="/dashboard"
                className={cn(
                  buttonVariants({ size: "lg", variant: "outline" }),
                  "rounded-full bg-white/80 px-5 backdrop-blur-sm dark:bg-white/5",
                )}
              >
                <LayoutDashboard className="size-4" />
                My Dashboard
                <ArrowRight className="size-3.5" />
              </Link>
              {onBrowseSkills && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={onBrowseSkills}
                  className="rounded-full text-xs text-muted-foreground hover:text-foreground"
                >
                  Browse directory
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={onToggleCollapse}
                className="rounded-full text-xs text-muted-foreground hover:text-foreground"
              >
                Hide banner
                <ChevronUp className="size-3.5" />
              </Button>
            </div>

            {/* Live Inventory Stats */}
            <div className="flex flex-wrap items-center gap-6 pt-1">
              <div className="flex items-center gap-2">
                <span className="flex size-8 items-center justify-center rounded-lg bg-black/[0.04] text-foreground dark:bg-white/[0.08]">
                  <Layers className="size-4" />
                </span>
                <div>
                  <p className="text-base leading-none font-semibold text-emerald-700 dark:text-emerald-300">
                    {publishedCount}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Published skills
                  </p>
                </div>
              </div>
              <div className="h-7 w-px bg-border" />
              <div>
                <p className="font-mono text-sm leading-none font-semibold">
                  GET /api/skills/[slug]
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Public JSON distribution
                </p>
              </div>
            </div>
          </div>

          {/* Right: SkillHub-style Glowing Frosted API Card */}
          <div id="api-quickstart" className="scroll-mt-24">
            <div className="install-card-glow rounded-2xl border border-white/80 p-5 backdrop-blur-xl dark:border-white/10 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--brand-blue)_12%,transparent)] text-[var(--brand-blue-ink)]">
                    <Terminal className="size-3.5" />
                  </span>
                  <span className="text-sm font-semibold">
                    Consume via Public API
                  </span>
                </div>
                <span
                  className={
                    isLive
                      ? "inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                      : "inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-yellow)]/75 px-2.5 py-0.5 text-[11px] font-semibold text-black/85"
                  }
                >
                  <span
                    className={
                      isLive
                        ? "size-1.5 rounded-full bg-emerald-500"
                        : "size-1.5 rounded-full bg-amber-600"
                    }
                  />
                  {isLive ? "Published endpoint" : "Example slug"}
                </span>
              </div>

              <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">
                {isLive
                  ? `Live endpoint for “${featuredSkill?.name}”. Only published skills are publicly readable.`
                  : "Publish a skill in Dashboard to expose its Markdown content over GET /api/skills/[slug]."}
              </p>

              {/* Copyable Command Box */}
              <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-black/8 bg-white/90 px-3.5 py-2.5 shadow-2xs dark:border-white/10 dark:bg-neutral-900/90">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                  {command}
                </code>
                <Button
                  type="button"
                  size="xs"
                  variant="secondary"
                  onClick={() => void handleCopy()}
                  aria-label="Copy API curl command"
                  className="shrink-0 rounded-lg px-2.5 font-medium"
                >
                  {copied ? (
                    <>
                      <Check className="size-3 text-emerald-600 dark:text-emerald-400" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3" />
                      Copy
                    </>
                  )}
                </Button>
              </div>

              {/* Response Shape Preview */}
              <div className="mt-3 rounded-xl border border-black/6 bg-black/[0.025] px-3.5 py-2.5 font-mono text-[11px] leading-relaxed text-muted-foreground dark:border-white/8 dark:bg-white/[0.03]">
                <div>{`GET /api/skills/${targetSlug} → 200 OK`}</div>
                <div className="truncate text-foreground/80">
                  {`{ "name", "slug": "${targetSlug}", "description", "content" }`}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="apple-divider" />
    </section>
  );
}
