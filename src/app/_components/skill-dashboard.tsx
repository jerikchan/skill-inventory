"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  Check,
  Copy,
  FilePlus2,
  Globe,
  Layers,
  LogOut,
  Pencil,
  Plus,
  Search,
  Terminal,
  Trash2,
} from "lucide-react";
import { authClient } from "~/server/better-auth/client";
import { api, type RouterOutputs } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { cn } from "~/lib/utils";
import { AuthCard } from "./auth-card";
import { TopNavbar } from "./top-navbar";

const emptySubscribe = () => () => undefined;

type DashboardTab = "skills" | "publish" | "api";
type StatusFilter = "all" | "published" | "draft";
type SkillItem = RouterOutputs["skill"]["list"][number];

interface SkillEditorFormProps {
  initialSkill: SkillItem | null;
  origin: string;
  onSaved: (message: string) => void;
  onCancel: () => void;
}

function SkillEditorForm({
  initialSkill,
  origin,
  onSaved,
  onCancel,
}: SkillEditorFormProps) {
  const utils = api.useUtils();
  const [form, setForm] = useState({
    name: initialSkill?.name ?? "",
    slug: initialSkill?.slug ?? "",
    description: initialSkill?.description ?? "",
    content: initialSkill?.content ?? "",
  });
  const [formError, setFormError] = useState("");
  const [publishAfterCreate, setPublishAfterCreate] = useState(false);

  const setStatus = api.skill.setStatus.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      void utils.skill.listPublished.invalidate();
    },
  });

  const save = api.skill.create.useMutation({
    onSuccess: async (created) => {
      if (publishAfterCreate && created) {
        await setStatus.mutateAsync({ id: created.id, status: "published" });
        onSaved(`“${created.name}” published successfully.`);
      } else {
        void utils.skill.list.invalidate();
        onSaved("Draft saved successfully.");
      }
      setPublishAfterCreate(false);
    },
    onError: () => {
      setPublishAfterCreate(false);
    },
  });

  const update = api.skill.update.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      void utils.skill.listPublished.invalidate();
      onSaved("Skill changes saved successfully.");
    },
  });

  const isBusy = save.isPending || update.isPending || setStatus.isPending;
  const previewSlug = form.slug.trim() || "code-review";
  const slugValid =
    form.slug.trim() === "" ||
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.slug.trim());

  function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
    shouldPublish = false,
  ) {
    event.preventDefault();
    setFormError("");
    const slug = form.slug.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setFormError(
        "Use lowercase letters and numbers separated by single hyphens.",
      );
      return;
    }
    const payload = {
      name: form.name.trim(),
      slug,
      description: form.description.trim(),
      content: form.content.trim(),
    };
    if (!payload.name || !payload.content) {
      setFormError("Name and Markdown content are required.");
      return;
    }

    if (initialSkill) {
      update.mutate({ id: initialSkill.id, data: payload });
    } else {
      setPublishAfterCreate(shouldPublish);
      save.mutate(payload);
    }
  }

  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
      <Card>
        <CardHeader>
          <CardTitle>
            {initialSkill ? `Edit “${initialSkill.name}”` : "Publish a skill"}
          </CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {initialSkill
              ? "Update the metadata or Markdown instructions below."
              : "Author structured instructions. Save as a private draft or publish immediately to the public directory."}
          </p>
        </CardHeader>
        <CardContent>
          <form
            className="space-y-5"
            onSubmit={(e) => handleSubmit(e, false)}
          >
            <div className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input
                  id="name"
                  required
                  maxLength={120}
                  autoComplete="off"
                  placeholder="Code Review Checklist"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="slug">Slug</Label>
                <Input
                  id="slug"
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  placeholder="code-review"
                />
                <p
                  className={cn(
                    "text-xs",
                    slugValid ? "text-muted-foreground" : "text-destructive",
                  )}
                >
                  Lowercase letters, numbers, and single hyphens.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Input
                id="description"
                maxLength={500}
                placeholder="Concise summary of when and how agents should use this skill."
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="content">Markdown content</Label>
              <textarea
                id="content"
                required
                className="min-h-72 w-full rounded-xl border bg-background px-3.5 py-2.5 font-mono text-sm focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]/40 focus-visible:outline-none"
                aria-describedby="content-help"
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="# Instructions&#10;&#10;## When to use&#10;- ...&#10;&#10;## Steps&#10;1. ..."
              />
              <p id="content-help" className="text-xs text-muted-foreground">
                Markdown is supported. Include context, steps, and expected
                output.
              </p>
            </div>

            {(Boolean(formError) ||
              Boolean(save.error) ||
              Boolean(update.error) ||
              Boolean(setStatus.error)) && (
              <p role="alert" className="text-sm text-destructive">
                {(formError !== "" ? formError : undefined) ??
                  save.error?.message ??
                  update.error?.message ??
                  setStatus.error?.message}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {initialSkill ? (
                <>
                  <Button
                    type="submit"
                    disabled={isBusy}
                    className="rounded-full bg-[var(--brand-blue)] px-5 text-white hover:bg-[var(--brand-blue)]/90"
                  >
                    {isBusy ? "Saving…" : "Save changes"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isBusy}
                    onClick={onCancel}
                    className="rounded-full px-5"
                  >
                    Cancel
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    disabled={isBusy}
                    onClick={(e) => {
                      const formEl = e.currentTarget.form;
                      if (formEl && !formEl.reportValidity()) return;
                      handleSubmit(
                        {
                          preventDefault: () => undefined,
                        } as React.FormEvent<HTMLFormElement>,
                        true,
                      );
                    }}
                    className="rounded-full bg-[var(--brand-blue)] px-5 text-white hover:bg-[var(--brand-blue)]/90"
                  >
                    {isBusy && publishAfterCreate
                      ? "Publishing…"
                      : "Publish now"}
                  </Button>
                  <Button
                    type="submit"
                    variant="outline"
                    disabled={isBusy}
                    className="rounded-full px-5"
                  >
                    {isBusy && !publishAfterCreate ? "Saving…" : "Save draft"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={isBusy}
                    onClick={onCancel}
                    className="rounded-full"
                  >
                    Cancel
                  </Button>
                </>
              )}
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Side Preview Card */}
      <div className="space-y-4">
        <div className="install-card-glow rounded-2xl border border-white/80 p-5 backdrop-blur-xl dark:border-white/10">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Globe className="size-4 text-[var(--brand-blue-ink)]" />
            <span>Endpoint Preview</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            Once published, agents and scripts can fetch this skill directly as
            JSON:
          </p>
          <div className="mt-3 rounded-xl border border-black/8 bg-white/90 px-3 py-2.5 font-mono text-xs break-all text-foreground dark:border-white/10 dark:bg-neutral-900/90">
            GET {origin}/api/skills/{previewSlug}
          </div>
          <div className="mt-3 space-y-1.5 text-xs text-muted-foreground">
            <p>• Drafts stay private and return 404 on the public API.</p>
            <p>• Published skills appear on the Homepage directory right away.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SkillDashboard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, isPending: authPending } = authClient.useSession();
  const utils = api.useUtils();

  const {
    data: skills = [],
    error,
    isPending,
  } = api.skill.list.useQuery(undefined, {
    enabled: !!session,
  });

  const origin = useSyncExternalStore(
    emptySubscribe,
    () => window.location.origin,
    () => "http://localhost:3000",
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const tabParam = searchParams.get("tab");
  const editParam = searchParams.get("edit");
  const editId = editParam ? Number.parseInt(editParam, 10) : null;

  const activeTab: DashboardTab =
    editId !== null && !Number.isNaN(editId)
      ? "publish"
      : tabParam === "publish" || tabParam === "api"
        ? tabParam
        : "skills";

  const editingSkill = useMemo(() => {
    if (editId === null || Number.isNaN(editId)) return null;
    return skills.find((skill) => skill.id === editId) ?? null;
  }, [editId, skills]);

  const setStatus = api.skill.setStatus.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      void utils.skill.listPublished.invalidate();
    },
  });

  const remove = api.skill.delete.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      void utils.skill.listPublished.invalidate();
    },
  });

  const publishedSkills = useMemo(
    () => skills.filter((skill) => skill.status === "published"),
    [skills],
  );
  const draftCount = skills.length - publishedSkills.length;

  const filteredSkills = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return skills.filter((skill) => {
      if (statusFilter !== "all" && skill.status !== statusFilter) return false;
      if (!query) return true;
      return (
        skill.name.toLowerCase().includes(query) ||
        skill.slug.toLowerCase().includes(query) ||
        skill.description.toLowerCase().includes(query)
      );
    });
  }, [skills, statusFilter, searchQuery]);

  function navigateTab(tab: DashboardTab) {
    setNotice("");
    const href = tab === "skills" ? "/dashboard" : `/dashboard?tab=${tab}`;
    router.replace(href, { scroll: false });
  }

  function openEditSkill(id: number) {
    setNotice("");
    router.replace(`/dashboard?tab=publish&edit=${id}`, { scroll: false });
  }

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

  if (authPending) {
    return (
      <div className="min-h-screen bg-background">
        <TopNavbar authenticated={false} />
        <main className="mx-auto flex min-h-[calc(100vh-61px)] max-w-5xl items-center justify-center px-6">
          <p role="status" className="text-sm text-muted-foreground">
            Checking your session…
          </p>
        </main>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="relative min-h-screen overflow-hidden bg-background">
        <TopNavbar authenticated={false} />
        <div
          aria-hidden="true"
          className="hero-glow top-10 -left-16 h-72 w-72 bg-[#3957ff]/25"
        />
        <div
          aria-hidden="true"
          className="hero-glow top-24 right-0 h-64 w-64 bg-[#af52de]/20"
        />
        <main className="relative mx-auto flex min-h-[calc(100vh-61px)] max-w-md flex-col justify-center gap-4 px-6 py-12">
          <AuthCard />
          <div className="text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              <ArrowLeft className="size-3.5" />
              Back to SkillHub Home
            </Link>
          </div>
        </main>
      </div>
    );
  }

  const userInitial =
    (session.user.name || session.user.email || "U")
      .trim()
      .charAt(0)
      .toUpperCase() || "U";

  const sidebarItems = [
    {
      key: "skills" as const,
      label: "My Skills",
      icon: Layers,
      badge: skills.length,
    },
    {
      key: "publish" as const,
      label: editingSkill ? "Edit Skill" : "Publish Skill",
      icon: FilePlus2,
      badge: null,
    },
    {
      key: "api" as const,
      label: "Public API",
      icon: Terminal,
      badge: publishedSkills.length,
    },
  ];

  return (
    <div className="min-h-screen bg-background">
      <TopNavbar
        authenticated
        userEmail={session.user.email}
        publishedCount={publishedSkills.length}
        onApiClick={() => navigateTab("api")}
        onSignOut={() => void authClient.signOut()}
      />

      {/* Mobile Tab Switcher */}
      <div className="border-b border-border/80 bg-sidebar/80 px-4 py-2.5 backdrop-blur-md lg:hidden">
        <div className="flex items-center gap-2 overflow-x-auto">
          {sidebarItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => navigateTab(item.key)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors",
                  active
                    ? "bg-[color-mix(in_srgb,var(--brand-blue)_12%,transparent)] text-[var(--brand-blue-ink)]"
                    : "text-muted-foreground hover:bg-black/5 dark:hover:bg-white/5",
                )}
              >
                <Icon className="size-3.5" />
                <span>{item.label}</span>
                {item.badge !== null && (
                  <span className="rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] leading-none dark:bg-white/10">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Left-Right Dashboard Shell (SkillHub Dashboard Style) */}
      <div className="mx-auto grid min-h-[calc(100vh-61px)] w-full max-w-[1440px] lg:grid-cols-[260px_minmax(0,1fr)]">
        {/* Left Sidebar */}
        <aside className="hidden flex-col justify-between border-r border-sidebar-border bg-sidebar/85 px-4 py-6 backdrop-blur-xl lg:sticky lg:top-[61px] lg:flex lg:h-[calc(100vh-61px)]">
          <div className="space-y-6">
            {/* User Identity */}
            <div className="flex items-center gap-3 rounded-2xl border border-black/6 bg-white/80 p-3 shadow-2xs dark:border-white/10 dark:bg-white/[0.04]">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#3957ff] to-[#007aff] text-sm font-semibold text-white">
                {userInitial}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">
                  {session.user.name || "Workspace Member"}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {session.user.email}
                </p>
              </div>
            </div>

            {/* Sidebar Nav */}
            <nav aria-label="Dashboard sections" className="space-y-1">
              <p className="px-3 pb-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                Workspace
              </p>
              {sidebarItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigateTab(item.key)}
                    className={cn(
                      "flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                      active
                        ? "bg-[color-mix(in_srgb,var(--brand-blue)_12%,transparent)] text-[var(--brand-blue-ink)]"
                        : "text-sidebar-foreground/75 hover:bg-black/[0.04] hover:text-sidebar-foreground dark:hover:bg-white/[0.05]",
                    )}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="size-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.badge !== null && (
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[11px] leading-none font-semibold",
                          active
                            ? "bg-[var(--brand-blue)]/15 text-[var(--brand-blue-ink)]"
                            : "bg-black/[0.05] text-muted-foreground dark:bg-white/10",
                        )}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Sidebar Actions */}
          <div className="space-y-1 border-t border-sidebar-border pt-4">
            <Link
              href="/"
              className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-black/[0.04] hover:text-foreground dark:hover:bg-white/[0.05]"
            >
              <ArrowLeft className="size-4" />
              <span>Back to Home</span>
            </Link>
            <button
              type="button"
              onClick={() => void authClient.signOut()}
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
            >
              <LogOut className="size-4" />
              <span>Sign out</span>
            </button>
          </div>
        </aside>

        {/* Right Main Panel */}
        <main className="min-w-0 px-4 py-6 sm:px-8 lg:px-10 lg:py-8">
          <div className="mx-auto max-w-5xl space-y-6">
            {notice && (
              <div
                role="status"
                className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
              >
                <span>{notice}</span>
                <button
                  type="button"
                  onClick={() => setNotice("")}
                  className="text-xs font-medium underline underline-offset-4"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* TAB 1: My Skills Management */}
            {activeTab === "skills" && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
                  <div>
                    <p className="text-xs font-semibold tracking-[0.16em] text-[var(--brand-blue-ink)] uppercase">
                      Dashboard
                    </p>
                    <h1 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl">
                      My Skills
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Manage drafts, publish updates to the homepage, and
                      maintain your reusable team instructions.
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => navigateTab("publish")}
                    className="rounded-full bg-[var(--brand-blue)] px-4 text-white hover:bg-[var(--brand-blue)]/90"
                  >
                    <Plus className="size-4" />
                    Publish skill
                  </Button>
                </div>

                {/* KPI Overview Strip */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <Card size="sm">
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-muted-foreground">
                        Total skills
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold">
                        {skills.length}
                      </p>
                    </CardContent>
                  </Card>
                  <Card size="sm">
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-muted-foreground">
                        Published live
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold text-emerald-700 dark:text-emerald-300">
                        {publishedSkills.length}
                      </p>
                    </CardContent>
                  </Card>
                  <Card size="sm">
                    <CardContent className="p-4">
                      <p className="text-xs font-medium text-muted-foreground">
                        Drafts
                      </p>
                      <p className="mt-1.5 text-2xl font-semibold">
                        {draftCount}
                      </p>
                    </CardContent>
                  </Card>
                </div>

                {/* Filter & Search */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    role="tablist"
                    aria-label="Filter skills by status"
                    className="inline-flex rounded-full border border-border/80 bg-muted/40 p-1"
                  >
                    {(
                      [
                        { key: "all", label: "All", count: skills.length },
                        {
                          key: "published",
                          label: "Published",
                          count: publishedSkills.length,
                        },
                        { key: "draft", label: "Draft", count: draftCount },
                      ] as const
                    ).map((tab) => {
                      const selected = statusFilter === tab.key;
                      return (
                        <button
                          key={tab.key}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => setStatusFilter(tab.key)}
                          className={
                            selected
                              ? "inline-flex items-center gap-1.5 rounded-full bg-background px-3 py-1 text-xs font-medium text-foreground shadow-2xs"
                              : "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                          }
                        >
                          <span>{tab.label}</span>
                          <span className="text-[11px] opacity-70">
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="relative w-full sm:w-64">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      type="search"
                      aria-label="Search skills"
                      placeholder="Search name or slug…"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-8 rounded-full pl-8 text-xs"
                    />
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
                  >
                    <p className="font-medium">Skills couldn’t be loaded</p>
                    <p className="mt-1 text-muted-foreground">
                      Check your connection and try again.
                    </p>
                    <Button
                      className="mt-3"
                      size="sm"
                      variant="outline"
                      onClick={() => void utils.skill.list.invalidate()}
                    >
                      Try again
                    </Button>
                  </div>
                )}

                <div className="space-y-3">
                  {isPending && (
                    <div
                      role="status"
                      className="rounded-xl border p-8 text-center"
                    >
                      <p className="font-medium">Loading your skills…</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        This usually takes a moment.
                      </p>
                    </div>
                  )}

                  {filteredSkills.map((skill) => {
                    const isPublished = skill.status === "published";
                    const isCopied = copiedSlug === skill.slug;
                    return (
                      <Card key={skill.id}>
                        <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="truncate font-semibold">
                                {skill.name}
                              </span>
                              <span
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${isPublished ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}
                              >
                                {skill.status}
                              </span>
                            </div>
                            <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
                              /{skill.slug}
                            </p>
                            <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">
                              {skill.description || "No description added."}
                            </p>
                          </div>

                          <div className="flex flex-wrap shrink-0 items-center gap-2 border-t pt-3 sm:justify-end sm:border-0 sm:pt-0">
                            {isPublished && (
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => void handleCopyCurl(skill.slug)}
                                className="rounded-full"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="size-3.5" />
                                    API
                                  </>
                                )}
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-label={`Edit ${skill.name}`}
                              onClick={() => openEditSkill(skill.id)}
                              className="rounded-full"
                            >
                              <Pencil className="size-3.5" />
                              Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={setStatus.isPending}
                              aria-label={`${isPublished ? "Unpublish" : "Publish"} ${skill.name}`}
                              onClick={() =>
                                setStatus.mutate({
                                  id: skill.id,
                                  status: isPublished ? "draft" : "published",
                                })
                              }
                              className="rounded-full"
                            >
                              {isPublished ? "Unpublish" : "Publish"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={remove.isPending}
                              aria-label={`Delete ${skill.name}`}
                              onClick={() => {
                                if (window.confirm(`Delete “${skill.name}”?`))
                                  remove.mutate({ id: skill.id });
                              }}
                              className="rounded-full text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                              Delete
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}

                  {!isPending &&
                    !filteredSkills.length &&
                    skills.length > 0 &&
                    !error && (
                      <div className="rounded-xl border border-dashed p-8 text-center">
                        <p className="font-medium">No matching skills</p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          Try clearing your search query or switching status
                          filter.
                        </p>
                        <Button
                          className="mt-4 rounded-full"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setStatusFilter("all");
                            setSearchQuery("");
                          }}
                        >
                          Reset filters
                        </Button>
                      </div>
                    )}

                  {!isPending && !skills.length && !error && (
                    <div className="rounded-2xl border border-dashed p-10 text-center">
                      <p className="font-medium">Your inventory is ready</p>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Create your first skill to give your team reusable
                        instructions.
                      </p>
                      <Button
                        className="mt-4 rounded-full bg-[var(--brand-blue)] text-white hover:bg-[var(--brand-blue)]/90"
                        onClick={() => navigateTab("publish")}
                      >
                        <Plus className="size-4" />
                        Publish your first skill
                      </Button>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 2: Publish / Edit Skill */}
            {activeTab === "publish" && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
                  <div>
                    <p className="text-xs font-semibold tracking-[0.16em] text-[var(--brand-blue-ink)] uppercase">
                      Studio
                    </p>
                    <h1 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl">
                      {editingSkill ? "Edit Skill" : "Publish Skill"}
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {editingSkill
                        ? "Refine your skill instructions and save changes."
                        : "Draft a new skill or publish it directly to the Skill Inventory directory."}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => navigateTab("skills")}
                    className="rounded-full"
                  >
                    <ArrowLeft className="size-3.5" />
                    Back to My Skills
                  </Button>
                </div>

                {editId !== null && isPending ? (
                  <div
                    role="status"
                    className="rounded-xl border p-8 text-center text-sm text-muted-foreground"
                  >
                    Loading skill details…
                  </div>
                ) : (
                  <SkillEditorForm
                    key={editingSkill ? `edit-${editingSkill.id}` : "new"}
                    initialSkill={editingSkill}
                    origin={origin}
                    onSaved={(msg) => {
                      setNotice(msg);
                      router.replace("/dashboard", { scroll: false });
                    }}
                    onCancel={() => navigateTab("skills")}
                  />
                )}
              </>
            )}

            {/* TAB 3: Public API Endpoints */}
            {activeTab === "api" && (
              <>
                <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
                  <div>
                    <p className="text-xs font-semibold tracking-[0.16em] text-[var(--brand-blue-ink)] uppercase">
                      Distribution
                    </p>
                    <h1 className="mt-1.5 text-2xl font-semibold tracking-tight sm:text-3xl">
                      Public API Endpoints
                    </h1>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Published skills are automatically served as JSON via{" "}
                      <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">
                        GET /api/skills/[slug]
                      </code>
                      .
                    </p>
                  </div>
                  <Button
                    type="button"
                    onClick={() => navigateTab("publish")}
                    className="rounded-full bg-[var(--brand-blue)] px-4 text-white hover:bg-[var(--brand-blue)]/90"
                  >
                    <Plus className="size-4" />
                    Publish skill
                  </Button>
                </div>

                {publishedSkills.length === 0 ? (
                  <div className="rounded-2xl border border-dashed p-10 text-center">
                    <p className="font-medium">No published endpoints yet</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Publish a skill from My Skills or create a new one to get
                      a live public endpoint.
                    </p>
                    <div className="mt-4 flex justify-center gap-3">
                      <Button
                        variant="outline"
                        className="rounded-full"
                        onClick={() => navigateTab("skills")}
                      >
                        Go to My Skills
                      </Button>
                      <Button
                        className="rounded-full bg-[var(--brand-blue)] text-white hover:bg-[var(--brand-blue)]/90"
                        onClick={() => navigateTab("publish")}
                      >
                        Publish skill
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {publishedSkills.map((skill) => {
                      const command = `curl -s ${origin}/api/skills/${skill.slug}`;
                      const isCopied = copiedSlug === skill.slug;
                      return (
                        <Card key={skill.id}>
                          <CardContent className="space-y-3 p-5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-semibold">{skill.name}</p>
                                <p className="text-xs text-muted-foreground">
                                  {skill.description ||
                                    "Publicly accessible skill"}
                                </p>
                              </div>
                              <span className="rounded-full bg-emerald-500/12 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                200 OK · Public
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 rounded-xl border bg-muted/40 px-3.5 py-2.5">
                              <code className="min-w-0 flex-1 truncate font-mono text-xs">
                                {command}
                              </code>
                              <Button
                                type="button"
                                size="xs"
                                variant="secondary"
                                onClick={() => void handleCopyCurl(skill.slug)}
                                className="shrink-0 rounded-lg"
                              >
                                {isCopied ? (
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
                          </CardContent>
                        </Card>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
