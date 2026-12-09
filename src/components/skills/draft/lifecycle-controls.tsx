"use client";

import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Ban,
  CheckCircle2,
  RotateCcw,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Separator } from "~/components/ui/separator";
import type { InlineServerError } from "./types";

export interface LifecycleVersionItem {
  readonly id: string;
  readonly version: string;
  readonly status: "published" | "deprecated";
  readonly publishedAt: Date;
}

interface LifecycleControlsProps {
  slug: string;
  skillStatus: "active" | "archived";
  archivedAt: Date | null;
  latestVersion: string | null;
  versions: readonly LifecycleVersionItem[];
  isRollingBack: boolean;
  isDeprecating: boolean;
  isArchiving: boolean;
  isDeleting: boolean;
  feedback: { kind: "success" | "error"; message: string } | null;
  error: InlineServerError | null;
  onRollback: (targetVersion: string) => void;
  onDeprecate: (version: string) => void;
  onArchive: () => void;
  onDeleteUnpublished: () => void;
}

export function LifecycleControls({
  slug,
  skillStatus,
  archivedAt,
  latestVersion,
  versions,
  isRollingBack,
  isDeprecating,
  isArchiving,
  isDeleting,
  feedback,
  error,
  onRollback,
  onDeprecate,
  onArchive,
  onDeleteUnpublished,
}: LifecycleControlsProps) {
  const isArchived = skillStatus === "archived";
  const hasPublishedVersions = versions.length > 0;
  const activePublishedVersions = versions.filter(
    (item) => item.status === "published",
  );
  const deprecatableVersions = activePublishedVersions.filter(
    (item) => item.version !== latestVersion,
  );

  const [selectedRollback, setSelectedRollback] = useState<string>("");
  const [selectedDeprecate, setSelectedDeprecate] = useState<string>("");
  const [confirmDeprecate, setConfirmDeprecate] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [archiveConfirmInput, setArchiveConfirmInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState("");

  const effectiveRollbackTarget = activePublishedVersions.some(
    (item) => item.version === selectedRollback,
  )
    ? selectedRollback
    : (activePublishedVersions.find((item) => item.version !== latestVersion)
        ?.version ??
      activePublishedVersions[0]?.version ??
      "");

  const effectiveDeprecateTarget = deprecatableVersions.some(
    (item) => item.version === selectedDeprecate,
  )
    ? selectedDeprecate
    : (deprecatableVersions[0]?.version ?? "");

  return (
    <Card size="sm">
      <CardHeader className="border-border border-b">
        <CardTitle className="flex items-center gap-2 text-sm">
          <ShieldAlert className="text-muted-foreground size-4" />
          Lifecycle Controls (Owner / Admin)
        </CardTitle>
        <CardDescription className="text-xs">
          Manage the <span className="font-mono">latest</span> channel pointer,
          deprecate older versions, archive published skills, or delete
          unpublished skills.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {feedback ? (
          <div
            className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
              feedback.kind === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-destructive/40 bg-destructive/10 text-destructive"
            }`}
            role="status"
          >
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>{feedback.message}</span>
          </div>
        ) : null}

        {error ? (
          <div
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <div>
              {error.field ? (
                <span className="bg-destructive/15 mr-1.5 rounded px-1 py-0.5 font-mono text-[11px] font-medium">
                  {error.field}
                </span>
              ) : null}
              <span>{error.message}</span>
            </div>
          </div>
        ) : null}

        <div className="grid gap-3 md:grid-cols-2">
          <div className="border-border space-y-2 rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="rollback-select" className="text-xs font-medium">
                Rollback <span className="font-mono">latest</span> Channel
              </Label>
              {latestVersion ? (
                <span className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[11px]">
                  current: {latestVersion}
                </span>
              ) : null}
            </div>
            <p className="text-muted-foreground text-xs">
              Point <span className="font-mono">latest</span> to any
              non-deprecated published version.
            </p>
            {activePublishedVersions.length > 0 ? (
              <div className="flex items-center gap-2 pt-1">
                <select
                  id="rollback-select"
                  value={effectiveRollbackTarget}
                  onChange={(event) => setSelectedRollback(event.target.value)}
                  disabled={isArchived || isRollingBack}
                  className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-8 flex-1 rounded-lg border px-2.5 font-mono text-xs outline-none focus-visible:ring-3 disabled:opacity-50"
                >
                  {activePublishedVersions.map((item) => (
                    <option key={item.id} value={item.version}>
                      {item.version}
                      {item.version === latestVersion
                        ? " (current latest)"
                        : ""}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={
                    isArchived ||
                    isRollingBack ||
                    !effectiveRollbackTarget ||
                    effectiveRollbackTarget === latestVersion
                  }
                  onClick={() => onRollback(effectiveRollbackTarget)}
                >
                  <RotateCcw className="size-3.5" />
                  {isRollingBack ? "Updating…" : "Set latest"}
                </Button>
              </div>
            ) : (
              <p className="text-muted-foreground text-xs italic">
                No non-deprecated published versions available.
              </p>
            )}
          </div>

          <div className="border-border space-y-2 rounded-lg border p-3">
            <Label htmlFor="deprecate-select" className="text-xs font-medium">
              Deprecate Published Version
            </Label>
            <p className="text-muted-foreground text-xs">
              Irreversible. Deprecated versions remain readable by exact version
              but cannot become <span className="font-mono">latest</span>. Move{" "}
              <span className="font-mono">latest</span> first to deprecate it.
            </p>
            {deprecatableVersions.length > 0 ? (
              <div className="space-y-2 pt-1">
                <div className="flex items-center gap-2">
                  <select
                    id="deprecate-select"
                    value={effectiveDeprecateTarget}
                    onChange={(event) => {
                      setSelectedDeprecate(event.target.value);
                      setConfirmDeprecate(false);
                    }}
                    disabled={isDeprecating}
                    className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-8 flex-1 rounded-lg border px-2.5 font-mono text-xs outline-none focus-visible:ring-3 disabled:opacity-50"
                  >
                    {deprecatableVersions.map((item) => (
                      <option key={item.id} value={item.version}>
                        {item.version}
                      </option>
                    ))}
                  </select>
                  {!confirmDeprecate ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={isDeprecating || !effectiveDeprecateTarget}
                      onClick={() => setConfirmDeprecate(true)}
                    >
                      <Ban className="size-3.5" />
                      Deprecate
                    </Button>
                  ) : null}
                </div>

                {confirmDeprecate ? (
                  <div className="border-destructive/30 bg-destructive/5 flex flex-wrap items-center justify-between gap-2 rounded-md border px-2.5 py-2 text-xs">
                    <span className="text-destructive">
                      Permanently deprecate{" "}
                      <span className="font-mono font-semibold">
                        {effectiveDeprecateTarget}
                      </span>
                      ?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="destructive"
                        disabled={isDeprecating}
                        onClick={() => {
                          setConfirmDeprecate(false);
                          onDeprecate(effectiveDeprecateTarget);
                        }}
                      >
                        {isDeprecating ? "Deprecating…" : "Confirm"}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={isDeprecating}
                        onClick={() => setConfirmDeprecate(false)}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-muted-foreground text-xs italic">
                {activePublishedVersions.length === 1
                  ? "Only one published version exists (current latest). Publish another version before deprecating it, or archive the skill."
                  : "No non-latest published versions available to deprecate."}
              </p>
            )}
          </div>
        </div>

        <Separator />

        <div className="border-destructive/30 bg-destructive/5 space-y-3 rounded-lg border p-3.5">
          <div className="text-destructive flex items-center gap-2 text-xs font-semibold">
            <AlertTriangle className="size-4 shrink-0" />
            Danger Zone
          </div>

          {isArchived ? (
            <div className="text-muted-foreground text-xs">
              This skill was archived
              {archivedAt ? ` on ${archivedAt.toLocaleString()}` : ""}. Its slug
              is permanently reserved, draft editing is disabled, and historical
              versions remain readable by exact version.
            </div>
          ) : hasPublishedVersions ? (
            <div className="space-y-2.5">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <p className="text-foreground text-xs font-medium">
                    Archive Skill
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Irreversible. Hides this skill from default search, disables
                    new drafts and publishing, and permanently reserves{" "}
                    <span className="font-mono">{slug}</span>. Historical
                    versions remain readable via API.
                  </p>
                </div>
                {!confirmArchive ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isArchiving}
                    onClick={() => setConfirmArchive(true)}
                    className="shrink-0"
                  >
                    <Archive className="size-3.5" />
                    Archive Skill
                  </Button>
                ) : null}
              </div>

              {confirmArchive ? (
                <div className="border-destructive/40 bg-background space-y-2 rounded-md border p-3">
                  <p className="text-destructive text-xs">
                    Type <span className="font-mono font-semibold">{slug}</span>{" "}
                    to confirm archiving this skill permanently.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={archiveConfirmInput}
                      onChange={(event) =>
                        setArchiveConfirmInput(event.target.value)
                      }
                      placeholder={slug}
                      className="h-7 max-w-xs font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={archiveConfirmInput !== slug || isArchiving}
                      onClick={() => {
                        setConfirmArchive(false);
                        setArchiveConfirmInput("");
                        onArchive();
                      }}
                    >
                      {isArchiving ? "Archiving…" : "Confirm Permanent Archive"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isArchiving}
                      onClick={() => {
                        setConfirmArchive(false);
                        setArchiveConfirmInput("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <p className="text-foreground text-xs font-medium">
                    Delete Unpublished Skill
                  </p>
                  <p className="text-muted-foreground text-xs">
                    This skill has zero published versions. Deleting it
                    permanently removes all draft files and releases the slug{" "}
                    <span className="font-mono">{slug}</span>.
                  </p>
                </div>
                {!confirmDelete ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isDeleting}
                    onClick={() => setConfirmDelete(true)}
                    className="shrink-0"
                  >
                    <Trash2 className="size-3.5" />
                    Delete Skill
                  </Button>
                ) : null}
              </div>

              {confirmDelete ? (
                <div className="border-destructive/40 bg-background space-y-2 rounded-md border p-3">
                  <p className="text-destructive text-xs">
                    Type <span className="font-mono font-semibold">{slug}</span>{" "}
                    to permanently delete this unpublished skill.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={deleteConfirmInput}
                      onChange={(event) =>
                        setDeleteConfirmInput(event.target.value)
                      }
                      placeholder={slug}
                      className="h-7 max-w-xs font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={deleteConfirmInput !== slug || isDeleting}
                      onClick={() => {
                        setConfirmDelete(false);
                        setDeleteConfirmInput("");
                        onDeleteUnpublished();
                      }}
                    >
                      {isDeleting ? "Deleting…" : "Confirm Permanent Delete"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isDeleting}
                      onClick={() => {
                        setConfirmDelete(false);
                        setDeleteConfirmInput("");
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
