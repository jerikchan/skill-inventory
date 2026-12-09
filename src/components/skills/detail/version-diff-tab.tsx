"use client";

import { cn } from "cn";
import { AlertCircle, ArrowLeftRight, FileDiff } from "lucide-react";
import { useMemo, useState } from "react";

import { StatusBadge } from "~/components/layout/status-badge";
import { Button } from "~/components/ui/button";
import { api, type RouterOutputs } from "~/trpc/react";

type SkillVersionSummary =
  RouterOutputs["skill"]["getBySlug"]["versions"][number];

interface RefOption {
  readonly value: string;
  readonly label: string;
}

function UnifiedDiffLines({ patch }: { readonly patch: string }) {
  const lines = patch.split("\n");

  return (
    <div className="overflow-x-auto font-mono text-xs leading-5">
      {lines.map((line, index) => {
        const isHeader =
          line.startsWith("===") ||
          line.startsWith("Index:") ||
          line.startsWith("--- ") ||
          line.startsWith("+++ ");
        const isHunk = line.startsWith("@@");
        const isAdded = !isHeader && line.startsWith("+");
        const isRemoved = !isHeader && line.startsWith("-");

        return (
          <div
            key={index}
            className={cn(
              "px-3 py-0.5 whitespace-pre",
              isHeader && "bg-muted/60 text-muted-foreground",
              isHunk &&
                "bg-sky-500/10 font-medium text-sky-700 dark:text-sky-300",
              isAdded &&
                "bg-emerald-500/12 text-emerald-900 dark:text-emerald-200",
              isRemoved && "bg-rose-500/12 text-rose-900 dark:text-rose-200",
              !isHeader &&
                !isHunk &&
                !isAdded &&
                !isRemoved &&
                "text-foreground/85",
            )}
          >
            {line || " "}
          </div>
        );
      })}
    </div>
  );
}

export function VersionDiffTab({
  slug,
  versions,
  latestVersion,
  hasDraft,
}: {
  readonly slug: string;
  readonly versions: readonly SkillVersionSummary[];
  readonly latestVersion: string | null;
  readonly hasDraft: boolean;
}) {
  const refOptions = useMemo<RefOption[]>(() => {
    const opts: RefOption[] = [];
    if (hasDraft) {
      opts.push({ value: "draft", label: "draft (unreleased)" });
    }
    if (latestVersion) {
      opts.push({ value: "latest", label: `latest (v${latestVersion})` });
    }
    for (const version of versions) {
      const suffix = version.status === "deprecated" ? " (deprecated)" : "";
      opts.push({
        value: version.version,
        label: `v${version.version}${suffix}`,
      });
    }
    return opts;
  }, [versions, latestVersion, hasDraft]);

  const initialPair = useMemo(() => {
    if (versions.length >= 2) {
      return {
        from: versions[1]!.version,
        to: versions[0]!.version,
      };
    }
    if (versions.length === 1 && hasDraft) {
      return {
        from: versions[0]!.version,
        to: "draft",
      };
    }
    if (versions.length === 1) {
      return {
        from: versions[0]!.version,
        to: versions[0]!.version,
      };
    }
    if (hasDraft) {
      return { from: "draft", to: "draft" };
    }
    return { from: "", to: "" };
  }, [versions, hasDraft]);

  const [fromRef, setFromRef] = useState(initialPair.from);
  const [toRef, setToRef] = useState(initialPair.to);
  const [showUnchanged, setShowUnchanged] = useState(false);

  const validFrom = refOptions.some((opt) => opt.value === fromRef)
    ? fromRef
    : initialPair.from;
  const validTo = refOptions.some((opt) => opt.value === toRef)
    ? toRef
    : initialPair.to;

  const diffQuery = api.skill.diffVersions.useQuery(
    {
      slug,
      fromRef: validFrom,
      toRef: validTo,
    },
    {
      enabled: Boolean(validFrom && validTo),
    },
  );

  if (refOptions.length === 0) {
    return (
      <div className="border-border bg-card text-muted-foreground rounded-xl border border-dashed p-10 text-center text-sm">
        No versions or draft available to diff yet.
      </div>
    );
  }

  const diffResult = diffQuery.data;
  const displayedFiles = diffResult
    ? showUnchanged
      ? diffResult.diff.files
      : diffResult.diff.changedFiles
    : [];

  return (
    <div className="flex flex-col gap-4">
      <div className="border-border bg-card flex flex-wrap items-end justify-between gap-3 rounded-xl border p-4">
        <div className="flex flex-wrap items-end gap-2.5">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="diff-from-ref"
              className="text-muted-foreground text-xs font-medium"
            >
              Base (from)
            </label>
            <select
              id="diff-from-ref"
              value={validFrom}
              onChange={(e) => setFromRef(e.target.value)}
              className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-8 rounded-lg border px-2.5 font-mono text-xs outline-none focus-visible:ring-3"
            >
              {refOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon"
            title="Swap refs"
            aria-label="Swap base and target refs"
            onClick={() => {
              setFromRef(validTo);
              setToRef(validFrom);
            }}
          >
            <ArrowLeftRight className="size-3.5" />
          </Button>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="diff-to-ref"
              className="text-muted-foreground text-xs font-medium"
            >
              Compare (to)
            </label>
            <select
              id="diff-to-ref"
              value={validTo}
              onChange={(e) => setToRef(e.target.value)}
              className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-8 rounded-lg border px-2.5 font-mono text-xs outline-none focus-visible:ring-3"
            >
              {refOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {diffResult && (
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge tone="added" mono>
              +{diffResult.diff.summary.added} added
            </StatusBadge>
            <StatusBadge tone="modified" mono>
              ~{diffResult.diff.summary.modified} modified
            </StatusBadge>
            <StatusBadge tone="removed" mono>
              -{diffResult.diff.summary.removed} removed
            </StatusBadge>
            <StatusBadge tone="neutral" mono>
              {diffResult.diff.summary.unchanged} unchanged
            </StatusBadge>

            {diffResult.diff.summary.unchanged > 0 && (
              <label className="text-muted-foreground ml-1 inline-flex cursor-pointer items-center gap-1.5 text-xs select-none">
                <input
                  type="checkbox"
                  checked={showUnchanged}
                  onChange={(e) => setShowUnchanged(e.target.checked)}
                  className="accent-primary size-3.5"
                />
                <span>Show unchanged</span>
              </label>
            )}
          </div>
        )}
      </div>

      {diffQuery.error && (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{diffQuery.error.message}</span>
        </div>
      )}

      {diffQuery.isLoading ? (
        <div className="border-border bg-muted/40 h-64 animate-pulse rounded-xl border" />
      ) : displayedFiles.length === 0 ? (
        <div className="border-border bg-card flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-14 text-center">
          <FileDiff className="text-muted-foreground size-6" />
          <p className="text-sm font-medium">No differences found</p>
          <p className="text-muted-foreground text-xs">
            <span className="font-mono">{validFrom}</span> and{" "}
            <span className="font-mono">{validTo}</span> have identical file
            contents and modes.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {displayedFiles.map((entry) => {
            const modeChanged =
              entry.fromMode && entry.toMode && entry.fromMode !== entry.toMode;
            return (
              <div
                key={entry.path}
                className="border-border bg-card overflow-hidden rounded-xl border"
              >
                <div className="border-border bg-muted/35 flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={
                        entry.status === "unchanged" ? "neutral" : entry.status
                      }
                      mono
                    >
                      {entry.status}
                    </StatusBadge>
                    <span className="text-foreground truncate font-mono text-xs font-medium">
                      {entry.path}
                    </span>
                  </div>

                  <div className="text-muted-foreground flex items-center gap-2 font-mono text-[11px]">
                    {modeChanged ? (
                      <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 text-amber-800 dark:text-amber-300">
                        mode {entry.fromMode} → {entry.toMode}
                      </span>
                    ) : entry.toMode || entry.fromMode ? (
                      <span>mode {entry.toMode ?? entry.fromMode}</span>
                    ) : null}
                  </div>
                </div>

                {entry.status === "unchanged" ? (
                  <div className="text-muted-foreground px-3.5 py-2 text-xs">
                    Unchanged file.
                  </div>
                ) : entry.isBinary ? (
                  <div className="text-muted-foreground px-3.5 py-3 font-mono text-xs">
                    Binary file changed (
                    {entry.fromSha256
                      ? `sha256:${entry.fromSha256.slice(0, 12)}`
                      : "none"}{" "}
                    →{" "}
                    {entry.toSha256
                      ? `sha256:${entry.toSha256.slice(0, 12)}`
                      : "none"}
                    )
                  </div>
                ) : entry.unifiedDiff ? (
                  <UnifiedDiffLines patch={entry.unifiedDiff} />
                ) : modeChanged ? (
                  <div className="text-muted-foreground px-3.5 py-2.5 text-xs">
                    File permissions changed without content modifications.
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
