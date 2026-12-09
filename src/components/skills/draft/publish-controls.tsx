"use client";

import { AlertCircle, Rocket, Trash2 } from "lucide-react";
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
import { suggestNextVersion, type InlineServerError } from "./types";

interface PublishControlsProps {
  hasServerDraft: boolean;
  isDirty: boolean;
  disabled: boolean;
  highestVersion: string | null;
  version: string;
  changelog: string;
  isPublishing: boolean;
  isDiscarding: boolean;
  publishError: InlineServerError | null;
  discardError: InlineServerError | null;
  onVersionChange: (value: string) => void;
  onChangelogChange: (value: string) => void;
  onPublish: () => void;
  onDiscard: () => void;
}

export function PublishControls({
  hasServerDraft,
  isDirty,
  disabled,
  highestVersion,
  version,
  changelog,
  isPublishing,
  isDiscarding,
  publishError,
  discardError,
  onVersionChange,
  onChangelogChange,
  onPublish,
  onDiscard,
}: PublishControlsProps) {
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const suggested = suggestNextVersion(highestVersion);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onPublish();
  }

  return (
    <Card size="sm">
      <CardHeader className="border-border border-b">
        <CardTitle className="flex items-center gap-2 text-sm">
          <Rocket className="text-muted-foreground size-4" />
          Publish Immutable Version
        </CardTitle>
        <CardDescription className="text-xs">
          Published versions are immutable snapshots with a deterministic{" "}
          <span className="font-mono">skbox-v1</span> package hash and update
          the <span className="font-mono">latest</span> channel atomically.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {isDirty ? (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            You have unsaved editor changes. Save your draft first so the
            published snapshot includes your latest edits.
          </div>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[220px_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="publish-version" className="text-xs">
                Version (Semver)
              </Label>
              <Input
                id="publish-version"
                value={version}
                onChange={(event) => onVersionChange(event.target.value)}
                placeholder={suggested}
                disabled={disabled || isPublishing}
                className="font-mono"
              />
              <p className="text-muted-foreground text-[11px]">
                {highestVersion ? (
                  <>
                    Current highest:{" "}
                    <span className="text-foreground font-mono font-medium">
                      {highestVersion}
                    </span>{" "}
                    (must be strictly greater, e.g.{" "}
                    <button
                      type="button"
                      disabled={disabled || isPublishing}
                      onClick={() => onVersionChange(suggested)}
                      className="hover:text-foreground font-mono underline underline-offset-2"
                    >
                      {suggested}
                    </button>
                    )
                  </>
                ) : (
                  <>
                    Strict 3-part Semver (e.g.{" "}
                    <button
                      type="button"
                      disabled={disabled || isPublishing}
                      onClick={() => onVersionChange("1.0.0")}
                      className="hover:text-foreground font-mono underline underline-offset-2"
                    >
                      1.0.0
                    </button>
                    , no prerelease suffix)
                  </>
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="publish-changelog" className="text-xs">
                Changelog
              </Label>
              <textarea
                id="publish-changelog"
                value={changelog}
                onChange={(event) => onChangelogChange(event.target.value)}
                disabled={disabled || isPublishing}
                rows={3}
                placeholder="Summarize what changed in this version..."
                className="border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 w-full rounded-lg border bg-transparent px-2.5 py-2 text-sm transition-colors outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50"
              />
            </div>
          </div>

          {publishError ? (
            <div
              className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
              role="alert"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <div>
                {publishError.field ? (
                  <span className="bg-destructive/15 mr-1.5 rounded px-1 py-0.5 font-mono text-[11px] font-medium">
                    {publishError.field}
                  </span>
                ) : null}
                <span>{publishError.message}</span>
              </div>
            </div>
          ) : null}

          {discardError ? (
            <div
              className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
              role="alert"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{discardError.message}</span>
            </div>
          ) : null}

          <div className="border-border flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {hasServerDraft ? (
                confirmDiscard ? (
                  <>
                    <span className="text-destructive text-xs">
                      Discard this active draft?
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={disabled || isDiscarding}
                      onClick={() => {
                        setConfirmDiscard(false);
                        onDiscard();
                      }}
                    >
                      {isDiscarding ? "Discarding…" : "Confirm Discard"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={isDiscarding}
                      onClick={() => setConfirmDiscard(false)}
                    >
                      Cancel
                    </Button>
                  </>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={disabled || isPublishing || isDiscarding}
                    onClick={() => setConfirmDiscard(true)}
                  >
                    <Trash2 className="size-3.5" />
                    Discard Draft
                  </Button>
                )
              ) : (
                <span className="text-muted-foreground text-xs">
                  Save the draft first to enable publishing.
                </span>
              )}
            </div>

            <Button
              type="submit"
              size="sm"
              disabled={
                disabled ||
                !hasServerDraft ||
                isDirty ||
                version.trim().length === 0 ||
                isPublishing ||
                isDiscarding
              }
            >
              <Rocket className="size-3.5" />
              {isPublishing ? "Publishing…" : "Publish Version"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
