"use client";

import { FileCode2, FilePlus2, FileText, Lock, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  comparePosixPaths,
  computeFileBytes,
  formatBytes,
  type DraftEditorFile,
} from "./types";

interface FileTreeSidebarProps {
  files: DraftEditorFile[];
  selectedPath: string | null;
  disabled: boolean;
  onSelect: (path: string) => void;
  onToggleMode: (path: string) => void;
  onAddFile: (path: string) => string | null;
  onDeleteFile: (path: string) => void;
}

export function FileTreeSidebar({
  files,
  selectedPath,
  disabled,
  onSelect,
  onToggleMode,
  onAddFile,
  onDeleteFile,
}: FileTreeSidebarProps) {
  const [newPath, setNewPath] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [skillMdNotice, setSkillMdNotice] = useState(false);

  const sortedFiles = [...files].sort((a, b) =>
    comparePosixPaths(a.path, b.path),
  );
  const totalBytes = files.reduce(
    (sum, file) => sum + computeFileBytes(file),
    0,
  );

  function handleAddSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = newPath.trim();
    if (!trimmed) {
      setAddError("Enter a relative POSIX path, e.g. scripts/run.sh");
      return;
    }
    const err = onAddFile(trimmed);
    if (err) {
      setAddError(err);
      return;
    }
    setAddError(null);
    setNewPath("");
  }

  return (
    <aside className="border-border bg-muted/20 flex flex-col border-b lg:border-r lg:border-b-0">
      <div className="border-border flex items-center justify-between border-b px-4 py-3">
        <div>
          <h2 className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
            Package Files
          </h2>
          <p className="text-muted-foreground mt-0.5 font-mono text-xs">
            {files.length} {files.length === 1 ? "file" : "files"} ·{" "}
            {formatBytes(totalBytes)}
          </p>
        </div>
        <span className="border-border bg-background text-muted-foreground rounded-md border px-1.5 py-0.5 font-mono text-[11px]">
          max 5 MiB
        </span>
      </div>

      <form
        onSubmit={handleAddSubmit}
        className="border-border border-b px-3 py-2.5"
      >
        <div className="flex gap-1.5">
          <Input
            value={newPath}
            onChange={(event) => {
              setNewPath(event.target.value);
              if (addError) setAddError(null);
            }}
            placeholder="scripts/run.sh"
            disabled={disabled}
            aria-label="New file relative POSIX path"
            className="bg-background h-7 font-mono text-xs"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={disabled || newPath.trim().length === 0}
            className="h-7 shrink-0 px-2"
            title="Add file"
          >
            <FilePlus2 className="size-3.5" />
            Add
          </Button>
        </div>
        {addError ? (
          <p className="text-destructive mt-1.5 text-xs" role="alert">
            {addError}
          </p>
        ) : null}
      </form>

      {skillMdNotice ? (
        <div
          className="border-b border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
          role="status"
        >
          <span className="font-mono font-medium">SKILL.md</span> is required at
          the package root and cannot be deleted.
        </div>
      ) : null}

      <ul className="divide-border/60 flex-1 divide-y overflow-y-auto">
        {sortedFiles.map((file) => {
          const isSelected = file.path === selectedPath;
          const isRootManifest = file.path === "SKILL.md";
          const isExecutable = file.mode === "0755";

          return (
            <li
              key={file.path}
              className={`group flex items-center gap-1.5 px-2.5 py-2 transition-colors ${
                isSelected ? "bg-background shadow-xs" : "hover:bg-muted/50"
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(file.path)}
                className="flex min-w-0 flex-1 items-center gap-2 text-left"
              >
                {isExecutable ? (
                  <FileCode2 className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <FileText className="text-muted-foreground size-3.5 shrink-0" />
                )}
                <span
                  className={`truncate font-mono text-xs ${
                    isSelected
                      ? "text-foreground font-semibold"
                      : "text-foreground/85"
                  }`}
                  title={file.path}
                >
                  {file.path}
                </span>
              </button>

              <button
                type="button"
                onClick={() => onToggleMode(file.path)}
                disabled={disabled}
                title={
                  isExecutable
                    ? "Executable (0755) — click to switch to 0644"
                    : "Regular file (0644) — click to mark executable (0755)"
                }
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px] transition-colors disabled:pointer-events-none disabled:opacity-50 ${
                  isExecutable
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                    : "border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {file.mode}
              </button>

              <button
                type="button"
                disabled={disabled && !isRootManifest}
                onClick={() => {
                  if (isRootManifest) {
                    setSkillMdNotice(true);
                    return;
                  }
                  setSkillMdNotice(false);
                  onDeleteFile(file.path);
                }}
                title={
                  isRootManifest
                    ? "SKILL.md cannot be deleted"
                    : `Delete ${file.path}`
                }
                aria-label={
                  isRootManifest
                    ? "SKILL.md cannot be deleted"
                    : `Delete ${file.path}`
                }
                className={`shrink-0 rounded p-1 transition-colors ${
                  isRootManifest
                    ? "text-muted-foreground/40 hover:text-muted-foreground/70 cursor-not-allowed"
                    : "text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:pointer-events-none disabled:opacity-40"
                }`}
              >
                {isRootManifest ? (
                  <Lock className="size-3.5" />
                ) : (
                  <Trash2 className="size-3.5" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
