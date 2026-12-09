"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Check,
  Copy,
  Eye,
  Plus,
  Search,
  X,
} from "lucide-react";
import { authClient } from "~/server/better-auth/client";
import { api } from "~/trpc/react";
import { Button, buttonVariants } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import { HeroBanner } from "./hero-banner";
import { TopNavbar } from "./top-navbar";

const emptySubscribe = () => () => undefined;

export function SkillHome() {
  const { data: session } = authClient.useSession();
  const {
    data: skills = [],
    error,
    isPending,
    refetch,
  } = api.skill.listPublished.useQuery();

  const origin = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => "http://localhost:3000",
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [bannerCollapsed, setBannerCollapsed] = useState(false);
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const filteredSkills = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return skills;
    return skills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(query) ||
        skill.slug.toLowerCase().includes(query) ||
        skill.description.toLowerCase().includes(query),
    );
  }, [skills, searchQuery]);

  const previewSkill = useMemo(
    () => skills.find((skill) => skill.slug === selectedSlug) ?? null,
    [skills, selectedSlug],
  );

  const featuredSkill = previewSkill ?? skills[0] ?? null;

  async function handleCopyCurl(slug: string) {
    try {
      await navigator.clipboard.writeText(`curl -s ${origin}/api/skills/${slug}`);
      setCopiedSlug(slug);
      window.setTimeout(() => {
        setCopiedSlug((prev) => (prev === slug ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failures in restricted environments.
    }
  }

  function scrollToApi() {
    if (bannerCollapsed) setBannerCollapsed(false);
    window.setTimeout(() => {
      document
        .getElementById("api-quickstart")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 60);
  }

  function scrollToDirectory() {
    document
      .getElementById("inventory")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div id="top" className="min-h-screen bg-background">
      <TopNavbar
        authenticated={Boolean(session)}
        userEmail={session?.user.email}
        publishedCount={skills.length}
        onApiClick={scrollToApi}
        onSignOut={() => void authClient.signOut()}
      />

      <HeroBanner
        publishedCount={skills.length}
        featuredSkill={featuredSkill}
        collapsed={bannerCollapsed}
        onToggleCollapse={() => setBannerCollapsed((prev) => !prev)}
        onBrowseSkills={scrollToDirectory}
      />

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-10 lg:py-10">
        <section id="inventory" className="scroll-mt-24 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                Published skills
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {filteredSkills.length} of {skills.length}{" "}
                {skills.length === 1 ? "skill" : "skills"} available for public
                consumption
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  aria-label="Search published skills"
                  placeholder="Search name, slug, description…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="h-9 rounded-full pl-8 text-xs"
                />
              </div>
              <Link
                href="/dashboard"
                className={cn(
                  buttonVariants({ size: "sm", variant: "outline" }),
                  "rounded-full px-3.5",
                )}
              >
                Manage in Dashboard
                <ArrowUpRight className="size-3.5" />
              </Link>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
            >
              <p className="font-medium">Published skills couldn’t be loaded</p>
              <p className="mt-1 text-muted-foreground">
                Check your connection and try again.
              </p>
              <Button
                className="mt-3"
                size="sm"
                variant="outline"
                onClick={() => void refetch()}
              >
                Try again
              </Button>
            </div>
          )}

          {isPending && (
            <div role="status" className="rounded-xl border p-10 text-center">
              <p className="font-medium">Loading published skills…</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Fetching skills ready for your agents.
              </p>
            </div>
          )}

          {!isPending && filteredSkills.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredSkills.map((skill) => {
                const isSelected = selectedSlug === skill.slug;
                const isCopied = copiedSlug === skill.slug;
                return (
                  <Card
                    key={skill.id}
                    className={cn(
                      "flex flex-col justify-between transition-shadow hover:shadow-md",
                      isSelected && "ring-2 ring-[var(--brand-blue)]/45",
                    )}
                  >
                    <CardContent className="flex flex-1 flex-col justify-between gap-4 p-5">
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="truncate text-base font-semibold tracking-tight">
                            {skill.name}
                          </h3>
                          <span className="shrink-0 rounded-full bg-emerald-500/12 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                            published
                          </span>
                        </div>
                        <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                          /api/skills/{skill.slug}
                        </p>
                        <p className="mt-3 line-clamp-3 text-sm leading-relaxed text-muted-foreground">
                          {skill.description || "No description provided."}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t pt-3">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            setSelectedSlug(isSelected ? null : skill.slug)
                          }
                          className="rounded-full px-3"
                        >
                          <Eye className="size-3.5" />
                          {isSelected ? "Close preview" : "Preview"}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="secondary"
                          onClick={() => void handleCopyCurl(skill.slug)}
                          className="rounded-full px-3"
                        >
                          {isCopied ? (
                            <>
                              <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="size-3.5" />
                              Copy API
                            </>
                          )}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {!isPending &&
            !filteredSkills.length &&
            skills.length > 0 &&
            !error && (
              <div className="rounded-xl border border-dashed p-10 text-center">
                <p className="font-medium">No matching skills</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Try another search keyword to find published skills.
                </p>
                <Button
                  className="mt-4 rounded-full"
                  size="sm"
                  variant="outline"
                  onClick={() => setSearchQuery("")}
                >
                  Clear search
                </Button>
              </div>
            )}

          {!isPending && !skills.length && !error && (
            <div className="rounded-2xl border border-dashed p-10 text-center sm:p-12">
              <p className="text-base font-semibold">No published skills yet</p>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">
                Head to the Dashboard to create your first skill draft and
                publish it for your team.
              </p>
              <Link
                href="/dashboard?tab=publish"
                className={cn(
                  buttonVariants({ size: "default" }),
                  "mt-5 rounded-full bg-[var(--brand-blue)] px-5 text-white hover:bg-[var(--brand-blue)]/90",
                )}
              >
                <Plus className="size-4" />
                Publish your first skill
              </Link>
            </div>
          )}

          {/* Inline Read-Only Preview Panel */}
          {previewSkill && (
            <Card className="border-[var(--brand-blue)]/30 bg-card/95 shadow-md">
              <CardContent className="space-y-4 p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-semibold">
                        {previewSkill.name}
                      </h3>
                      <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        published
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      GET {origin}/api/skills/{previewSkill.slug}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void handleCopyCurl(previewSkill.slug)}
                      className="rounded-full"
                    >
                      {copiedSlug === previewSkill.slug ? (
                        <>
                          <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="size-3.5" />
                          Copy curl
                        </>
                      )}
                    </Button>
                    {session && (
                      <Link
                        href={`/dashboard?edit=${previewSkill.id}`}
                        className={cn(
                          buttonVariants({ size: "sm", variant: "secondary" }),
                          "rounded-full",
                        )}
                      >
                        Edit in Dashboard
                      </Link>
                    )}
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Close skill preview"
                      onClick={() => setSelectedSlug(null)}
                    >
                      <X className="size-4" />
                    </Button>
                  </div>
                </div>
                {previewSkill.description && (
                  <p className="text-sm text-muted-foreground">
                    {previewSkill.description}
                  </p>
                )}
                <pre className="max-h-96 overflow-auto rounded-xl border bg-muted/40 p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                  {previewSkill.content}
                </pre>
              </CardContent>
            </Card>
          )}
        </section>
      </main>
    </div>
  );
}
