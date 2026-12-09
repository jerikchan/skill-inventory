"use client";

import { cn } from "cn";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileDiff,
  FolderTree,
  History,
  Pencil,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { AuthRequiredState } from "~/components/layout/auth-required-state";
import { formatBytes, formatDateTime } from "~/components/layout/format";
import { StatusBadge } from "~/components/layout/status-badge";
import { Button, buttonVariants } from "~/components/ui/button";
import { api, type RouterOutputs } from "~/trpc/react";
import { AuditLogTab } from "./audit-log-tab";
import { CollaboratorsTab } from "./collaborators-tab";
import { FilesViewer } from "./files-viewer";
import { TagsEditor } from "./tags-editor";
import { VersionDiffTab } from "./version-diff-tab";

export interface CurrentUserSummary {
  readonly id: string;
  readonly email: string;
  readonly role: "user" | "admin";
}

export type SkillDetailData = RouterOutputs["skill"]["getBySlug"];

type DetailTab = "files" | "diff" | "collaborators" | "audit";

export function SkillDetailView({
  slug,
  currentUser,
  initialSkill,
}: {
  readonly slug: string;
  readonly currentUser: CurrentUserSummary | null;
  readonly initialSkill?: SkillDetailData;
}) {
  const [activeTab, setActiveTab] = useState<DetailTab>("files");
  const [userSelectedRef, setUserSelectedRef] = useState<string | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  const skillQuery = api.skill.getBySlug.useQuery(
    { slug, includeDraft: true },
    {
      initialData: initialSkill,
      retry: (failureCount, error) => {
        if (
          error.data?.code === "UNAUTHORIZED" ||
          error.data?.code === "NOT_FOUND"
        ) {
          return false;
        }
        return failureCount < 1;
      },
    },
  );

  const skill = skillQuery.data;

  const defaultRef = useMemo(() => {
    if (!skill) return null;
    if (skill.channels.latest) return "latest";
    return skill.versions[0]?.version ?? null;
  }, [skill]);

  const selectedRef = useMemo(() => {
    if (!skill) return null;
    if (!userSelectedRef) return defaultRef;
    if (userSelectedRef === "latest" && skill.channels.latest) {
      return "latest";
    }
    if (skill.versions.some((version) => version.version === userSelectedRef)) {
      return userSelectedRef;
    }
    return defaultRef;
  }, [skill, userSelectedRef, defaultRef]);

  const selectedVersionSummary = useMemo(() => {
    if (!skill || !selectedRef) return null;
    const resolvedSemver =
      selectedRef === "latest" ? skill.channels.latest : selectedRef;
    if (!resolvedSemver) return null;
    return (
      skill.versions.find((version) => version.version === resolvedSemver) ??
      null
    );
  }, [skill, selectedRef]);

  if (skillQuery.error?.data?.code === "UNAUTHORIZED") {
    return <AuthRequiredState nextPath={`/skills/${slug}`} />;
  }

  if (skillQuery.error?.data?.code === "NOT_FOUND") {
    return (
      <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
        <h1 className="text-xl font-semibold">Skill not found</h1>
        <p className="text-muted-foreground text-sm">
          The skill <code className="font-mono">{slug}</code> does not exist or
          is not visible to your account.
        </p>
        <Link
          href="/"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Back to Catalog
        </Link>
      </div>
    );
  }

  if (skillQuery.error) {
    return (
      <div
        role="alert"
        className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span>{skillQuery.error.message}</span>
      </div>
    );
  }

  if (skillQuery.isLoading || !skill) {
    return (
      <div className="flex flex-col gap-4">
        <div className="border-border bg-muted/40 h-28 animate-pulse rounded-xl border" />
        <div className="border-border bg-muted/40 h-12 animate-pulse rounded-xl border" />
        <div className="border-border bg-muted/40 h-96 animate-pulse rounded-xl border" />
      </div>
    );
  }

  const memberEntry = currentUser
    ? skill.members.find((m) => m.userId === currentUser.id)
    : undefined;
  const isAdmin = currentUser?.role === "admin";
  const isOwnerOrAdmin = Boolean(isAdmin || memberEntry?.role === "owner");
  const canEdit = Boolean(
    isOwnerOrAdmin || memberEntry?.role === "collaborator",
  );

  const publisherMember = selectedVersionSummary
    ? skill.members.find((m) => m.userId === selectedVersionSummary.publishedBy)
    : undefined;

  async function handleCopyPackageHash(hash: string) {
    try {
      await navigator.clipboard.writeText(hash);
      setCopiedHash(true);
      setTimeout(() => setCopiedHash(false), 1800);
    } catch {
      // Clipboard unavailable in insecure context.
    }
  }

  const tabs: ReadonlyArray<{
    readonly id: DetailTab;
    readonly label: string;
    readonly icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: "files", label: "Files & SKILL.md", icon: FolderTree },
    { id: "diff", label: "Diff", icon: FileDiff },
    {
      id: "collaborators",
      label: `Collaborators (${skill.members.length})`,
      icon: Users,
    },
    { id: "audit", label: "Audit Log", icon: History },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="border-border bg-card flex flex-col gap-4 rounded-xl border p-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
          <div className="flex min-w-0 flex-col gap-1.5">
            <Link
              href="/"
              className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1.5 text-xs font-medium"
            >
              <ArrowLeft className="size-3.5" />
              <span>Catalog</span>
            </Link>

            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-foreground text-2xl font-semibold tracking-tight">
                {skill.displayName}
              </h1>
              <StatusBadge
                tone={skill.status === "archived" ? "archived" : "active"}
                mono
              >
                {skill.status}
              </StatusBadge>
              {skill.draft && (
                <StatusBadge tone="draft" mono>
                  draft
                  {skill.draft.version ? ` (${skill.draft.version})` : ""}
                </StatusBadge>
              )}
            </div>

            <div className="text-muted-foreground flex flex-wrap items-center gap-2 font-mono text-xs">
              <span>{skill.slug}</span>
              {skill.channels.latest && (
                <>
                  <span>·</span>
                  <span>latest → v{skill.channels.latest}</span>
                </>
              )}
            </div>

            {skill.description && (
              <p className="text-muted-foreground mt-1 max-w-3xl text-sm">
                {skill.description}
              </p>
            )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {canEdit && skill.status === "active" && (
              <Link
                href={`/skills/${encodeURIComponent(skill.slug)}/draft`}
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                <Pencil className="size-3.5" />
                <span>Edit Draft</span>
              </Link>
            )}

            {selectedRef && (
              <a
                href={`/api/v1/skills/${encodeURIComponent(skill.slug)}/versions/${encodeURIComponent(selectedRef)}/archive.zip`}
                download={`${skill.slug}-${selectedVersionSummary?.version ?? selectedRef}.zip`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                <Download className="size-3.5" />
                <span>Download ZIP</span>
              </a>
            )}
          </div>
        </div>

        <div className="border-border border-t pt-3.5">
          <TagsEditor slug={skill.slug} tags={skill.tags} canEdit={canEdit} />
        </div>

        {skill.versions.length > 0 && selectedRef && selectedVersionSummary ? (
          <div className="border-border flex flex-col gap-3 border-t pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <label
                  htmlFor="version-selector"
                  className="text-muted-foreground text-xs font-medium"
                >
                  Version
                </label>
                <select
                  id="version-selector"
                  value={selectedRef}
                  onChange={(e) => setUserSelectedRef(e.target.value)}
                  className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-8 rounded-lg border px-2.5 font-mono text-xs outline-none focus-visible:ring-3"
                >
                  {skill.channels.latest && (
                    <option value="latest">
                      latest (v{skill.channels.latest})
                    </option>
                  )}
                  {skill.versions.map((version) => (
                    <option key={version.id} value={version.version}>
                      v{version.version}
                      {version.version === skill.channels.latest
                        ? " [latest]"
                        : ""}
                      {version.status === "deprecated" ? " [deprecated]" : ""}
                    </option>
                  ))}
                </select>

                <StatusBadge
                  tone={
                    selectedVersionSummary.status === "deprecated"
                      ? "deprecated"
                      : "published"
                  }
                  mono
                >
                  {selectedVersionSummary.status}
                </StatusBadge>

                <span className="text-muted-foreground font-mono text-xs">
                  {selectedVersionSummary.fileCount}{" "}
                  {selectedVersionSummary.fileCount === 1 ? "file" : "files"} ·{" "}
                  {formatBytes(selectedVersionSummary.totalBytes)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div
                  className="border-border bg-muted/50 text-foreground inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[11px]"
                  title={selectedVersionSummary.packageHash}
                >
                  <span className="max-w-[230px] truncate sm:max-w-[340px]">
                    {selectedVersionSummary.packageHash}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="Copy package hash"
                    onClick={() =>
                      handleCopyPackageHash(selectedVersionSummary.packageHash)
                    }
                  >
                    {copiedHash ? (
                      <Check className="size-3 text-emerald-600" />
                    ) : (
                      <Copy className="size-3" />
                    )}
                  </Button>
                </div>
              </div>
            </div>

            <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span>
                Published{" "}
                <span className="text-foreground/85 font-mono">
                  {formatDateTime(selectedVersionSummary.publishedAt)}
                </span>
              </span>
              {selectedVersionSummary.publishedBy && (
                <span>
                  by{" "}
                  <span className="text-foreground/85 font-mono">
                    {publisherMember
                      ? `${publisherMember.name} (${publisherMember.email})`
                      : selectedVersionSummary.publishedBy}
                  </span>
                </span>
              )}
              {selectedVersionSummary.changelog && (
                <span className="text-foreground/85">
                  Changelog: {selectedVersionSummary.changelog}
                </span>
              )}
            </div>

            {selectedVersionSummary.status === "deprecated" && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <span>
                  Version{" "}
                  <code className="font-mono">
                    v{selectedVersionSummary.version}
                  </code>{" "}
                  is deprecated
                  {selectedVersionSummary.deprecatedAt
                    ? ` (since ${formatDateTime(selectedVersionSummary.deprecatedAt)})`
                    : ""}
                  . It remains downloadable by exact version but cannot be
                  assigned to <code className="font-mono">latest</code>.
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="border-border text-muted-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 text-xs">
            <span>
              No published versions yet. This Skill is currently visible only to
              members and admins as an unpublished draft.
            </span>
          </div>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Skill detail sections"
        className="border-border flex items-center gap-1 overflow-x-auto border-b"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                "inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap transition-colors",
                active
                  ? "border-foreground text-foreground"
                  : "text-muted-foreground hover:border-border hover:text-foreground border-transparent",
              )}
            >
              <Icon className="size-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel">
        {activeTab === "files" && (
          <FilesViewer
            slug={skill.slug}
            selectedRef={selectedRef}
            hasDraft={skill.draft !== null}
            canEdit={canEdit}
          />
        )}
        {activeTab === "diff" && (
          <VersionDiffTab
            slug={skill.slug}
            versions={skill.versions}
            latestVersion={skill.channels.latest}
            hasDraft={skill.draft !== null}
          />
        )}
        {activeTab === "collaborators" && (
          <CollaboratorsTab
            slug={skill.slug}
            currentUserId={currentUser?.id ?? null}
            isOwnerOrAdmin={isOwnerOrAdmin}
          />
        )}
        {activeTab === "audit" && <AuditLogTab slug={skill.slug} />}
      </div>
    </div>
  );
}
