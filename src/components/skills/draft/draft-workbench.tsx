"use client";

import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  FilePlus2,
  Lock,
  RotateCcw,
  Save,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import { Button, buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { api } from "~/trpc/react";
import { FileTreeSidebar } from "./file-tree-sidebar";
import { LifecycleControls } from "./lifecycle-controls";
import { PublishControls } from "./publish-controls";
import {
  buildStarterSkillMd,
  comparePosixPaths,
  computeFileBytes,
  extractTrpcError,
  findHighestSemver,
  formatBytes,
  suggestNextVersion,
  type DraftEditorFile,
  type InlineServerError,
  type WorkbenchUser,
} from "./types";
import { ZipImportCard } from "./zip-import-card";

interface DraftWorkbenchProps {
  slug: string;
  currentUser: WorkbenchUser;
}

export function DraftWorkbench({ slug, currentUser }: DraftWorkbenchProps) {
  const router = useRouter();
  const utils = api.useUtils();

  const skillQuery = api.skill.getBySlug.useQuery(
    { slug, includeDraft: true },
    { retry: false },
  );

  const skillData = skillQuery.data;

  const membership = useMemo(
    () =>
      skillData?.members.find((member) => member.userId === currentUser.id) ??
      null,
    [skillData?.members, currentUser.id],
  );

  const isGlobalAdmin = currentUser.role === "admin";
  const isOwnerOrAdmin = isGlobalAdmin || membership?.role === "owner";
  const isMemberOrAdmin = isOwnerOrAdmin || membership?.role === "collaborator";
  const isArchived = skillData?.status === "archived";

  const hasServerDraft = Boolean(skillData?.draft);

  const draftQuery = api.skill.getDraft.useQuery(
    { slug },
    {
      enabled: Boolean(skillData) && hasServerDraft && isMemberOrAdmin,
      retry: false,
    },
  );

  const [files, setFiles] = useState<DraftEditorFile[]>([]);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const [isLocalNewDraft, setIsLocalNewDraft] = useState(false);
  const [isSeedingDraft, setIsSeedingDraft] = useState(false);
  const [seedNote, setSeedNote] = useState<string | null>(null);

  const [publishVersion, setPublishVersion] = useState("");
  const [publishChangelog, setPublishChangelog] = useState("");

  const [saveError, setSaveError] = useState<InlineServerError | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [takeoverError, setTakeoverError] = useState<InlineServerError | null>(
    null,
  );
  const [publishError, setPublishError] = useState<InlineServerError | null>(
    null,
  );
  const [discardError, setDiscardError] = useState<InlineServerError | null>(
    null,
  );
  const [publishedBanner, setPublishedBanner] = useState<{
    version: string;
    packageHash: string | null;
  } | null>(null);
  const [lifecycleError, setLifecycleError] =
    useState<InlineServerError | null>(null);
  const [lifecycleFeedback, setLifecycleFeedback] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);

  const lastSyncedKeyRef = useRef<string | null>(null);

  const highestVersion = useMemo(
    () =>
      skillData
        ? findHighestSemver(skillData.versions.map((v) => v.version))
        : null,
    [skillData],
  );

  useEffect(() => {
    const serverDraft = draftQuery.data;
    if (!serverDraft) return;

    const syncKey = `${serverDraft.draft.id}:${serverDraft.draft.updatedAt.getTime()}:${serverDraft.files.length}`;
    if (lastSyncedKeyRef.current === syncKey) return;
    lastSyncedKeyRef.current = syncKey;

    const nextFiles: DraftEditorFile[] = serverDraft.files
      .map((file) => ({
        path: file.path,
        mode: file.mode,
        content: file.content,
        encoding: file.encoding,
        isBinary: file.isBinary,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      }))
      .sort((a, b) => comparePosixPaths(a.path, b.path));

    setFiles(nextFiles);
    setSelectedPath((prev) =>
      prev && nextFiles.some((file) => file.path === prev)
        ? prev
        : (nextFiles[0]?.path ?? null),
    );
    setIsDirty(false);
    setIsLocalNewDraft(false);
    setSeedNote(null);
    setPublishChangelog(serverDraft.draft.changelog);
    setPublishVersion(
      (prev) =>
        serverDraft.draft.version ??
        (prev || suggestNextVersion(highestVersion)),
    );
  }, [draftQuery.data, highestVersion]);

  const activeDraftSummary = draftQuery.data?.draft ?? skillData?.draft ?? null;
  const draftOwnerId = activeDraftSummary?.draftOwnerId ?? null;
  const isOwnedByOther =
    draftOwnerId !== null && draftOwnerId !== currentUser.id;

  const draftOwnerLabel = useMemo(() => {
    if (!draftOwnerId) return null;
    if (draftOwnerId === currentUser.id) return `${currentUser.name} (you)`;
    const member = skillData?.members.find((m) => m.userId === draftOwnerId);
    if (member) return `${member.name} (${member.email})`;
    return `User ${draftOwnerId}`;
  }, [draftOwnerId, currentUser.id, currentUser.name, skillData?.members]);

  const editorDisabled =
    isArchived || !isMemberOrAdmin || (hasServerDraft && isOwnedByOther);

  const selectedFile = useMemo(
    () => files.find((file) => file.path === selectedPath) ?? null,
    [files, selectedPath],
  );

  async function refreshAll() {
    lastSyncedKeyRef.current = null;
    await Promise.all([
      utils.skill.getBySlug.invalidate({ slug, includeDraft: true }),
      utils.skill.getDraft.invalidate({ slug }),
    ]);
  }

  const saveDraftMutation = api.skill.saveDraftFiles.useMutation({
    onSuccess: async (result) => {
      setSaveError(null);
      setPublishError(null);
      setPublishedBanner(null);
      setSaveSuccess(
        result.created
          ? `Created draft with ${result.files.length} ${result.files.length === 1 ? "file" : "files"}.`
          : `Saved ${result.files.length} ${result.files.length === 1 ? "file" : "files"} to draft.`,
      );
      setIsDirty(false);
      setIsLocalNewDraft(false);
      await refreshAll();
    },
    onError: (error) => {
      setSaveSuccess(null);
      setSaveError(extractTrpcError(error));
    },
  });

  const takeoverMutation = api.skill.takeoverDraft.useMutation({
    onSuccess: async () => {
      setTakeoverError(null);
      setSaveSuccess("Draft ownership transferred to you.");
      await refreshAll();
    },
    onError: (error) => {
      setTakeoverError(extractTrpcError(error));
    },
  });

  const publishMutation = api.skill.publishDraft.useMutation({
    onSuccess: async (published) => {
      setPublishError(null);
      setSaveError(null);
      setSaveSuccess(null);
      setFiles([]);
      setSelectedPath(null);
      setIsDirty(false);
      setIsLocalNewDraft(false);
      setPublishChangelog("");
      setPublishedBanner({
        version: published.version ?? publishVersion,
        packageHash: published.packageHash,
      });
      await refreshAll();
    },
    onError: (error) => {
      setPublishError(extractTrpcError(error));
    },
  });

  const discardMutation = api.skill.discardDraft.useMutation({
    onSuccess: async () => {
      setDiscardError(null);
      setSaveError(null);
      setSaveSuccess("Active draft discarded.");
      setFiles([]);
      setSelectedPath(null);
      setIsDirty(false);
      setIsLocalNewDraft(false);
      setPublishChangelog("");
      await refreshAll();
    },
    onError: (error) => {
      setDiscardError(extractTrpcError(error));
    },
  });

  const rollbackMutation = api.skill.rollbackLatest.useMutation({
    onSuccess: async (result) => {
      setLifecycleError(null);
      setLifecycleFeedback({
        kind: "success",
        message: `Rolled back latest channel to v${result.version}.`,
      });
      await refreshAll();
    },
    onError: (error) => {
      setLifecycleFeedback(null);
      setLifecycleError(extractTrpcError(error));
    },
  });

  const deprecateMutation = api.skill.deprecateVersion.useMutation({
    onSuccess: async (result) => {
      setLifecycleError(null);
      setLifecycleFeedback({
        kind: "success",
        message: `Marked v${result.version ?? ""} as deprecated.`,
      });
      await refreshAll();
    },
    onError: (error) => {
      setLifecycleFeedback(null);
      setLifecycleError(extractTrpcError(error));
    },
  });

  const archiveMutation = api.skill.archiveSkill.useMutation({
    onSuccess: async () => {
      setLifecycleError(null);
      setLifecycleFeedback({
        kind: "success",
        message: "Skill archived permanently.",
      });
      await refreshAll();
    },
    onError: (error) => {
      setLifecycleFeedback(null);
      setLifecycleError(extractTrpcError(error));
    },
  });

  const deleteUnpublishedMutation = api.skill.deleteUnpublished.useMutation({
    onSuccess: () => {
      router.push("/");
      router.refresh();
    },
    onError: (error) => {
      setLifecycleFeedback(null);
      setLifecycleError(extractTrpcError(error));
    },
  });

  async function handleStartNewDraft() {
    if (!skillData || isArchived || !isMemberOrAdmin) return;
    setIsSeedingDraft(true);
    setSaveError(null);
    setSaveSuccess(null);
    setPublishedBanner(null);

    try {
      const latestRef = skillData.channels.latest;
      if (latestRef) {
        const manifest = await utils.skill.getVersionManifest.fetch({
          slug,
          ref: latestRef,
        });
        const seededFiles = await Promise.all(
          manifest.files.map(async (fileMeta) => {
            const fetched = await utils.skill.getVersionFile.fetch({
              slug,
              ref: manifest.version,
              path: fileMeta.path,
            });
            return {
              path: fetched.path,
              mode: fetched.mode,
              content: fetched.content,
              encoding: fetched.encoding,
              isBinary: fetched.isBinary,
              sizeBytes: fetched.sizeBytes,
              sha256: fetched.sha256,
            } satisfies DraftEditorFile;
          }),
        );
        seededFiles.sort((a, b) => comparePosixPaths(a.path, b.path));
        setFiles(seededFiles);
        setSelectedPath(seededFiles[0]?.path ?? null);
        setSeedNote(
          `Seeded from published v${manifest.version}. Click Save Draft to persist.`,
        );
      } else {
        const starter: DraftEditorFile = {
          path: "SKILL.md",
          mode: "0644",
          content: buildStarterSkillMd(skillData.slug, skillData.displayName),
          encoding: "utf8",
          isBinary: false,
        };
        setFiles([starter]);
        setSelectedPath("SKILL.md");
        setSeedNote("Seeded with starter SKILL.md. Click Save Draft to save.");
      }

      setIsLocalNewDraft(true);
      setIsDirty(true);
      setPublishVersion(suggestNextVersion(highestVersion));
      setPublishChangelog("");
    } catch (error) {
      setSaveError(extractTrpcError(error));
    } finally {
      setIsSeedingDraft(false);
    }
  }

  function handleAddFile(path: string): string | null {
    if (files.some((file) => file.path === path)) {
      return `File "${path}" already exists in the draft.`;
    }
    const nextFile: DraftEditorFile = {
      path,
      mode: "0644",
      content: "",
      encoding: "utf8",
      isBinary: false,
    };
    setFiles((prev) =>
      [...prev, nextFile].sort((a, b) => comparePosixPaths(a.path, b.path)),
    );
    setSelectedPath(path);
    setIsDirty(true);
    setSaveError(null);
    setSaveSuccess(null);
    return null;
  }

  function handleDeleteFile(path: string) {
    if (path === "SKILL.md") return;
    setFiles((prev) => {
      const next = prev.filter((file) => file.path !== path);
      if (selectedPath === path) {
        setSelectedPath(next[0]?.path ?? null);
      }
      return next;
    });
    setIsDirty(true);
    setSaveError(null);
    setSaveSuccess(null);
  }

  function handleToggleMode(path: string) {
    setFiles((prev) =>
      prev.map((file) =>
        file.path === path
          ? { ...file, mode: file.mode === "0755" ? "0644" : "0755" }
          : file,
      ),
    );
    setIsDirty(true);
    setSaveError(null);
    setSaveSuccess(null);
  }

  function handleContentChange(content: string) {
    if (!selectedPath) return;
    setFiles((prev) =>
      prev.map((file) =>
        file.path === selectedPath
          ? { ...file, content, encoding: "utf8", isBinary: false }
          : file,
      ),
    );
    setIsDirty(true);
    setSaveError(null);
    setSaveSuccess(null);
  }

  function handleResetLocalChanges() {
    if (!draftQuery.data) return;
    const serverFiles: DraftEditorFile[] = draftQuery.data.files
      .map((file) => ({
        path: file.path,
        mode: file.mode,
        content: file.content,
        encoding: file.encoding,
        isBinary: file.isBinary,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      }))
      .sort((a, b) => comparePosixPaths(a.path, b.path));
    setFiles(serverFiles);
    setSelectedPath((prev) =>
      prev && serverFiles.some((file) => file.path === prev)
        ? prev
        : (serverFiles[0]?.path ?? null),
    );
    setIsDirty(false);
    setSaveError(null);
    setSaveSuccess(null);
  }

  function handleSaveDraft() {
    setSaveError(null);
    setSaveSuccess(null);
    saveDraftMutation.mutate({
      slug,
      files: files.map((file) => ({
        path: file.path,
        mode: file.mode,
        content: file.content,
        encoding: file.encoding,
      })),
      changelog: publishChangelog,
      versionId: activeDraftSummary?.id,
    });
  }

  if (skillQuery.isLoading) {
    return (
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
        <div className="border-border space-y-1.5 border-b pb-5">
          <nav
            aria-label="Breadcrumb"
            className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs"
          >
            <Link href="/" className="hover:text-foreground">
              Registry
            </Link>
            <span>/</span>
            <Link
              href={`/skills/${encodeURIComponent(slug)}`}
              className="hover:text-foreground font-mono"
            >
              {slug}
            </Link>
            <span>/</span>
            <span className="text-foreground font-medium">Draft Workbench</span>
          </nav>
          <h1 className="text-foreground font-mono text-xl font-semibold tracking-tight">
            {slug}
          </h1>
        </div>
        <div className="border-border bg-muted/30 h-64 animate-pulse rounded-xl border" />
      </div>
    );
  }

  if (skillQuery.error || !skillData) {
    const err = extractTrpcError(skillQuery.error);
    return (
      <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:px-8">
        <Card>
          <CardHeader>
            <CardTitle>Unable to load skill draft</CardTitle>
            <CardDescription>{err.message}</CardDescription>
          </CardHeader>
          <CardContent className="flex gap-2">
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              <ArrowLeft className="size-4" />
              Back to Registry
            </Link>
          </CardContent>
        </Card>
      </div>
    );
  }

  const showEditor = hasServerDraft || isLocalNewDraft;

  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-border flex flex-col justify-between gap-4 border-b pb-5 sm:flex-row sm:items-end">
        <div className="space-y-1.5">
          <nav
            aria-label="Breadcrumb"
            className="text-muted-foreground flex flex-wrap items-center gap-1.5 text-xs"
          >
            <Link href="/" className="hover:text-foreground">
              Registry
            </Link>
            <span>/</span>
            <Link
              href={`/skills/${encodeURIComponent(skillData.slug)}`}
              className="hover:text-foreground font-mono"
            >
              {skillData.slug}
            </Link>
            <span>/</span>
            <span className="text-foreground font-medium">Draft Workbench</span>
          </nav>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-foreground text-xl font-semibold tracking-tight">
              {skillData.displayName}
            </h1>
            <span className="border-border bg-muted/60 text-muted-foreground rounded-md border px-2 py-0.5 font-mono text-xs">
              {skillData.slug}
            </span>
            {isArchived ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                <Archive className="size-3" />
                Archived
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Active
              </span>
            )}
            {skillData.channels.latest ? (
              <span className="border-border text-muted-foreground rounded-md border px-2 py-0.5 font-mono text-xs">
                latest: v{skillData.channels.latest}
              </span>
            ) : (
              <span className="border-border text-muted-foreground rounded-md border px-2 py-0.5 text-xs">
                Unpublished
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/skills/${encodeURIComponent(skillData.slug)}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ArrowLeft className="size-3.5" />
            Back to Skill
          </Link>
        </div>
      </div>

      {isArchived ? (
        <div
          className="flex items-start gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
          role="status"
        >
          <Archive className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">This skill is archived.</p>
            <p className="mt-0.5 text-xs opacity-90">
              Draft editing, ZIP import, and publishing are permanently
              disabled. You can still inspect lifecycle status and historical
              published versions.
            </p>
          </div>
        </div>
      ) : null}

      {!isMemberOrAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Lock className="text-muted-foreground size-4" />
              Read-only access
            </CardTitle>
            <CardDescription>
              Only this skill&apos;s owners, collaborators, or a global admin
              can view or edit drafts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link
              href={`/skills/${encodeURIComponent(skillData.slug)}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Return to Skill Details
            </Link>
          </CardContent>
        </Card>
      ) : null}

      {publishedBanner ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
          role="status"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">
                Published version{" "}
                <span className="font-mono">v{publishedBanner.version}</span> to{" "}
                <span className="font-mono">latest</span>.
              </p>
              {publishedBanner.packageHash ? (
                <p className="mt-0.5 font-mono text-xs opacity-85">
                  {publishedBanner.packageHash}
                </p>
              ) : null}
            </div>
          </div>
          <Link
            href={`/skills/${encodeURIComponent(skillData.slug)}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            View Published Skill
          </Link>
        </div>
      ) : null}

      {isMemberOrAdmin && hasServerDraft && activeDraftSummary ? (
        <div
          className={`flex flex-col justify-between gap-3 rounded-xl border px-4 py-3 sm:flex-row sm:items-center ${
            isOwnedByOther
              ? "border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
              : "border-border bg-muted/30 text-foreground"
          }`}
        >
          <div className="flex items-start gap-2.5 text-xs sm:items-center">
            {isOwnedByOther ? (
              <Lock className="mt-0.5 size-4 shrink-0 sm:mt-0" />
            ) : (
              <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 sm:mt-0 dark:text-emerald-400" />
            )}
            <div className="space-y-0.5">
              <p className="font-medium">
                Draft owner:{" "}
                <span className="font-mono">{draftOwnerLabel}</span>
                <span className="text-muted-foreground ml-2 font-normal">
                  · Last updated {activeDraftSummary.updatedAt.toLocaleString()}
                </span>
              </p>
              {isOwnedByOther ? (
                <p className="opacity-90">
                  {isOwnerOrAdmin
                    ? "Take over this draft to edit files, import a ZIP, or publish."
                    : "Read-only: collaborators can only edit, discard, or publish their own drafts."}
                </p>
              ) : null}
            </div>
          </div>

          {isOwnedByOther && isOwnerOrAdmin && !isArchived ? (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={takeoverMutation.isPending}
                onClick={() => takeoverMutation.mutate({ slug })}
              >
                <UserCheck className="size-3.5" />
                {takeoverMutation.isPending
                  ? "Taking over…"
                  : "Take over draft"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}

      {takeoverError ? (
        <div
          className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
          role="alert"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>{takeoverError.message}</span>
        </div>
      ) : null}

      {isMemberOrAdmin ? (
        showEditor ? (
          <div className="space-y-6">
            {draftQuery.isLoading && hasServerDraft ? (
              <Card>
                <CardContent className="text-muted-foreground py-12 text-center text-sm">
                  Loading draft files…
                </CardContent>
              </Card>
            ) : draftQuery.error && hasServerDraft ? (
              <Card>
                <CardContent className="py-6">
                  <div
                    className="text-destructive flex items-start gap-2 text-sm"
                    role="alert"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <span>{extractTrpcError(draftQuery.error).message}</span>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card className="gap-0 py-0">
                <div className="border-border bg-muted/20 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-foreground font-mono text-xs font-semibold">
                      {selectedFile?.path ?? "No file selected"}
                    </span>
                    {selectedFile ? (
                      <>
                        <span className="border-border bg-background text-muted-foreground rounded border px-1.5 py-0.5 font-mono text-[11px]">
                          {selectedFile.mode}
                        </span>
                        <span className="text-muted-foreground font-mono text-xs">
                          {formatBytes(computeFileBytes(selectedFile))}
                        </span>
                      </>
                    ) : null}
                    {isDirty ? (
                      <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                        Unsaved changes
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    {isDirty && hasServerDraft ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={saveDraftMutation.isPending}
                        onClick={handleResetLocalChanges}
                      >
                        <RotateCcw className="size-3.5" />
                        Reset
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        editorDisabled ||
                        files.length === 0 ||
                        saveDraftMutation.isPending
                      }
                      onClick={handleSaveDraft}
                    >
                      <Save className="size-3.5" />
                      {saveDraftMutation.isPending ? "Saving…" : "Save Draft"}
                    </Button>
                  </div>
                </div>

                {seedNote ? (
                  <div className="border-border bg-muted/40 text-muted-foreground border-b px-4 py-2 text-xs">
                    {seedNote}
                  </div>
                ) : null}

                {saveError ? (
                  <div
                    className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 border-b px-4 py-2.5 text-xs"
                    role="alert"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <div>
                      <span className="font-semibold">Validation failed: </span>
                      {saveError.field ? (
                        <span className="bg-destructive/15 mr-1.5 rounded px-1 py-0.5 font-mono text-[11px] font-medium">
                          {saveError.field}
                        </span>
                      ) : null}
                      <span>{saveError.message}</span>
                    </div>
                  </div>
                ) : null}

                {saveSuccess ? (
                  <div
                    className="flex items-center gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-700 dark:text-emerald-300"
                    role="status"
                  >
                    <CheckCircle2 className="size-3.5 shrink-0" />
                    <span>{saveSuccess}</span>
                  </div>
                ) : null}

                <div className="grid min-h-[460px] lg:grid-cols-[290px_1fr]">
                  <FileTreeSidebar
                    files={files}
                    selectedPath={selectedPath}
                    disabled={editorDisabled}
                    onSelect={setSelectedPath}
                    onToggleMode={handleToggleMode}
                    onAddFile={handleAddFile}
                    onDeleteFile={handleDeleteFile}
                  />

                  <div className="bg-background flex flex-col">
                    {selectedFile ? (
                      selectedFile.isBinary ? (
                        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                          <p className="text-foreground font-mono text-sm font-medium">
                            {selectedFile.path}
                          </p>
                          <p className="text-muted-foreground max-w-md text-xs">
                            Binary file (
                            {formatBytes(computeFileBytes(selectedFile))}). Its
                            raw bytes are preserved on save. Use ZIP import to
                            replace binary assets, or delete the file from the
                            sidebar.
                          </p>
                          {selectedFile.sha256 ? (
                            <p className="text-muted-foreground font-mono text-[11px]">
                              sha256:{selectedFile.sha256}
                            </p>
                          ) : null}
                        </div>
                      ) : (
                        <textarea
                          value={selectedFile.content}
                          onChange={(event) =>
                            handleContentChange(event.target.value)
                          }
                          disabled={editorDisabled}
                          spellCheck={false}
                          aria-label={`Editor for ${selectedFile.path}`}
                          className="text-foreground disabled:bg-muted/20 min-h-[460px] w-full flex-1 resize-y bg-transparent p-4 font-mono text-[13px] leading-relaxed outline-none disabled:cursor-not-allowed disabled:opacity-75"
                        />
                      )
                    ) : (
                      <div className="text-muted-foreground flex flex-1 items-center justify-center p-8 text-xs">
                        Select a file from the sidebar or add a new file to
                        begin editing.
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            )}

            <ZipImportCard
              slug={slug}
              disabled={editorDisabled}
              onImported={async () => {
                setSaveError(null);
                setPublishError(null);
                setIsDirty(false);
                setIsLocalNewDraft(false);
                await refreshAll();
              }}
            />

            <PublishControls
              hasServerDraft={hasServerDraft}
              isDirty={isDirty}
              disabled={editorDisabled}
              highestVersion={highestVersion}
              version={publishVersion}
              changelog={publishChangelog}
              isPublishing={publishMutation.isPending}
              isDiscarding={discardMutation.isPending}
              publishError={publishError}
              discardError={discardError}
              onVersionChange={(value) => {
                setPublishVersion(value);
                if (publishError) setPublishError(null);
              }}
              onChangelogChange={setPublishChangelog}
              onPublish={() => {
                setPublishError(null);
                publishMutation.mutate({
                  slug,
                  version: publishVersion.trim(),
                  changelog: publishChangelog,
                  versionId: activeDraftSummary?.id,
                });
              }}
              onDiscard={() => {
                setDiscardError(null);
                discardMutation.mutate({
                  slug,
                  versionId: activeDraftSummary?.id,
                });
              }}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">No active draft</CardTitle>
                <CardDescription>
                  {isArchived
                    ? "Archived skills cannot create new drafts."
                    : skillData.channels.latest
                      ? `Start a new draft pre-seeded with files from published v${skillData.channels.latest}, or upload a ZIP archive below.`
                      : "Start a new draft with a starter SKILL.md template, or upload a ZIP archive below."}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {saveError ? (
                  <div
                    className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
                    role="alert"
                  >
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{saveError.message}</span>
                  </div>
                ) : null}

                <Button
                  type="button"
                  disabled={isArchived || isSeedingDraft}
                  onClick={handleStartNewDraft}
                >
                  <FilePlus2 className="size-4" />
                  {isSeedingDraft
                    ? "Preparing draft…"
                    : skillData.channels.latest
                      ? `Start New Draft from v${skillData.channels.latest}`
                      : "Start New Draft"}
                </Button>
              </CardContent>
            </Card>

            {!isArchived ? (
              <ZipImportCard
                slug={slug}
                disabled={isArchived}
                onImported={async () => {
                  setSaveError(null);
                  setPublishedBanner(null);
                  await refreshAll();
                }}
              />
            ) : null}
          </div>
        )
      ) : null}

      {isOwnerOrAdmin ? (
        <LifecycleControls
          slug={skillData.slug}
          skillStatus={skillData.status}
          archivedAt={skillData.archivedAt}
          latestVersion={skillData.channels.latest}
          versions={skillData.versions}
          isRollingBack={rollbackMutation.isPending}
          isDeprecating={deprecateMutation.isPending}
          isArchiving={archiveMutation.isPending}
          isDeleting={deleteUnpublishedMutation.isPending}
          feedback={lifecycleFeedback}
          error={lifecycleError}
          onRollback={(targetVersion) => {
            setLifecycleError(null);
            setLifecycleFeedback(null);
            rollbackMutation.mutate({ slug, targetVersion });
          }}
          onDeprecate={(version) => {
            setLifecycleError(null);
            setLifecycleFeedback(null);
            deprecateMutation.mutate({ slug, version });
          }}
          onArchive={() => {
            setLifecycleError(null);
            setLifecycleFeedback(null);
            archiveMutation.mutate({ slug });
          }}
          onDeleteUnpublished={() => {
            setLifecycleError(null);
            setLifecycleFeedback(null);
            deleteUnpublishedMutation.mutate({ slug });
          }}
        />
      ) : null}
    </div>
  );
}
