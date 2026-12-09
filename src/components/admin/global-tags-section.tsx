"use client";

import {
  AlertCircle,
  Check,
  CheckCircle2,
  GitMerge,
  Pencil,
  Search,
  Tag,
  Trash2,
  X,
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
import { api } from "~/trpc/react";

type ActiveAction =
  | { kind: "rename"; tagId: string; newName: string }
  | { kind: "merge"; sourceTagId: string; targetTagId: string }
  | { kind: "delete"; tagId: string }
  | null;

export function GlobalTagsSection() {
  const utils = api.useUtils();
  const [searchQuery, setSearchQuery] = useState("");
  const [activeAction, setActiveAction] = useState<ActiveAction>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const tagsQuery = api.tag.listAll.useQuery({
    query: searchQuery.trim() || undefined,
    limit: 200,
  });

  const allTagsQuery = api.tag.listAll.useQuery({ limit: 200 });

  const renameMutation = api.tag.adminRename.useMutation({
    onSuccess: async (updated) => {
      setErrorMessage(null);
      setSuccessMessage(`Renamed tag to "${updated.name}".`);
      setActiveAction(null);
      await utils.tag.listAll.invalidate();
    },
    onError: (error) => {
      setSuccessMessage(null);
      setErrorMessage(error.message || "Failed to rename tag");
    },
  });

  const mergeMutation = api.tag.adminMerge.useMutation({
    onSuccess: async (result) => {
      setErrorMessage(null);
      setSuccessMessage(
        `Merged ${result.mergedSkillCount} ${result.mergedSkillCount === 1 ? "skill" : "skills"} into "${result.targetTag.name}".`,
      );
      setActiveAction(null);
      await utils.tag.listAll.invalidate();
    },
    onError: (error) => {
      setSuccessMessage(null);
      setErrorMessage(error.message || "Failed to merge tags");
    },
  });

  const deleteMutation = api.tag.adminDelete.useMutation({
    onSuccess: async (result) => {
      setErrorMessage(null);
      setSuccessMessage(`Deleted tag "${result.name}".`);
      setActiveAction(null);
      await utils.tag.listAll.invalidate();
    },
    onError: (error) => {
      setSuccessMessage(null);
      setErrorMessage(error.message || "Failed to delete tag");
    },
  });

  const tags = tagsQuery.data ?? [];
  const allTags = allTagsQuery.data ?? tags;
  const isBusy =
    renameMutation.isPending ||
    mergeMutation.isPending ||
    deleteMutation.isPending;

  return (
    <Card>
      <CardHeader className="border-border border-b">
        <CardTitle className="flex items-center gap-2 text-base">
          <Tag className="text-muted-foreground size-4" />
          Global Tag Governance
        </CardTitle>
        <CardDescription>
          Rename, merge duplicate tags, or delete unused tags across the
          registry. Tag updates do not change published skill versions or
          package hashes.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div className="relative max-w-xs flex-1">
            <Search className="text-muted-foreground pointer-events-none absolute top-2 left-2.5 size-4" />
            <Input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Filter tags…"
              className="pl-8"
              aria-label="Filter tags"
            />
          </div>
          <span className="text-muted-foreground font-mono text-xs">
            {tags.length} {tags.length === 1 ? "tag" : "tags"} shown
          </span>
        </div>

        {errorMessage ? (
          <div
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {successMessage ? (
          <div
            className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
            role="status"
          >
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>{successMessage}</span>
          </div>
        ) : null}

        {tagsQuery.isLoading ? (
          <div className="text-muted-foreground py-8 text-center text-sm">
            Loading tags…
          </div>
        ) : tagsQuery.error ? (
          <div
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{tagsQuery.error.message}</span>
          </div>
        ) : tags.length === 0 ? (
          <div className="border-border text-muted-foreground rounded-lg border border-dashed py-10 text-center text-sm">
            {searchQuery.trim()
              ? "No tags match your filter."
              : "No tags have been created yet."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-border text-muted-foreground border-b">
                  <th className="py-2.5 pr-4 font-medium">Tag</th>
                  <th className="py-2.5 pr-4 font-medium">Skills</th>
                  <th className="py-2.5 pr-4 font-medium">Created</th>
                  <th className="py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-border/70 divide-y">
                {tags.map((tag) => {
                  const isRenaming =
                    activeAction?.kind === "rename" &&
                    activeAction.tagId === tag.id;
                  const isMerging =
                    activeAction?.kind === "merge" &&
                    activeAction.sourceTagId === tag.id;
                  const isDeleting =
                    activeAction?.kind === "delete" &&
                    activeAction.tagId === tag.id;

                  const mergeTargets = allTags.filter(
                    (candidate) => candidate.id !== tag.id,
                  );

                  return (
                    <tr key={tag.id} className="align-middle">
                      <td className="py-3 pr-4">
                        {isRenaming ? (
                          <form
                            onSubmit={(event) => {
                              event.preventDefault();
                              renameMutation.mutate({
                                tagId: tag.id,
                                newName: activeAction.newName,
                              });
                            }}
                            className="flex items-center gap-1.5"
                          >
                            <Input
                              value={activeAction.newName}
                              maxLength={32}
                              onChange={(event) =>
                                setActiveAction({
                                  kind: "rename",
                                  tagId: tag.id,
                                  newName: event.target.value,
                                })
                              }
                              disabled={isBusy}
                              aria-label={`New name for ${tag.name}`}
                              className="h-7 max-w-[180px] font-mono text-xs"
                            />
                            <Button
                              type="submit"
                              size="xs"
                              disabled={
                                isBusy ||
                                activeAction.newName.trim().length === 0
                              }
                            >
                              <Check className="size-3" />
                              Save
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setActiveAction(null)}
                            >
                              <X className="size-3" />
                            </Button>
                          </form>
                        ) : (
                          <span className="border-border bg-muted/60 text-foreground inline-flex rounded-md border px-2 py-0.5 font-mono font-medium">
                            {tag.name}
                          </span>
                        )}
                      </td>

                      <td className="text-muted-foreground py-3 pr-4 font-mono">
                        {tag.skillCount}
                      </td>

                      <td className="text-muted-foreground py-3 pr-4 whitespace-nowrap">
                        {tag.createdAt.toLocaleDateString()}
                      </td>

                      <td className="py-3 text-right">
                        {isMerging ? (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <span className="text-muted-foreground">into</span>
                            <select
                              value={activeAction.targetTagId}
                              onChange={(event) =>
                                setActiveAction({
                                  kind: "merge",
                                  sourceTagId: tag.id,
                                  targetTagId: event.target.value,
                                })
                              }
                              disabled={isBusy}
                              aria-label={`Target tag to merge ${tag.name} into`}
                              className="border-input bg-background focus-visible:border-ring h-7 rounded-md border px-2 font-mono text-xs outline-none"
                            >
                              {mergeTargets.map((target) => (
                                <option key={target.id} value={target.id}>
                                  {target.name} ({target.skillCount})
                                </option>
                              ))}
                            </select>
                            <Button
                              type="button"
                              size="xs"
                              disabled={isBusy || !activeAction.targetTagId}
                              onClick={() =>
                                mergeMutation.mutate({
                                  sourceTagId: tag.id,
                                  targetTagId: activeAction.targetTagId,
                                })
                              }
                            >
                              {mergeMutation.isPending
                                ? "Merging…"
                                : "Confirm Merge"}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setActiveAction(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : isDeleting ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="text-destructive">
                              Delete ({tag.skillCount}{" "}
                              {tag.skillCount === 1 ? "skill" : "skills"})?
                            </span>
                            <Button
                              type="button"
                              size="xs"
                              variant="destructive"
                              disabled={isBusy}
                              onClick={() =>
                                deleteMutation.mutate({ tagId: tag.id })
                              }
                            >
                              {deleteMutation.isPending
                                ? "Deleting…"
                                : "Confirm"}
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              disabled={isBusy}
                              onClick={() => setActiveAction(null)}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy}
                              onClick={() => {
                                setErrorMessage(null);
                                setSuccessMessage(null);
                                setActiveAction({
                                  kind: "rename",
                                  tagId: tag.id,
                                  newName: tag.name,
                                });
                              }}
                            >
                              <Pencil className="size-3" />
                              Rename
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isBusy || mergeTargets.length === 0}
                              onClick={() => {
                                setErrorMessage(null);
                                setSuccessMessage(null);
                                setActiveAction({
                                  kind: "merge",
                                  sourceTagId: tag.id,
                                  targetTagId: mergeTargets[0]?.id ?? "",
                                });
                              }}
                            >
                              <GitMerge className="size-3" />
                              Merge
                            </Button>
                            <Button
                              type="button"
                              size="xs"
                              variant="destructive"
                              disabled={isBusy}
                              onClick={() => {
                                setErrorMessage(null);
                                setSuccessMessage(null);
                                setActiveAction({
                                  kind: "delete",
                                  tagId: tag.id,
                                });
                              }}
                            >
                              <Trash2 className="size-3" />
                              Delete
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
