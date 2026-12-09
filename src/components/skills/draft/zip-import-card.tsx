"use client";

import { AlertCircle, CheckCircle2, FileArchive, Upload } from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";

interface ZipImportCardProps {
  slug: string;
  disabled: boolean;
  onImported: (fileCount: number) => Promise<void>;
}

interface ZipImportResponseBody {
  draft?: {
    fileCount?: number;
  };
  files?: unknown[];
  error?: {
    code?: string;
    message?: string;
    field?: string;
  };
}

export function ZipImportCard({
  slug,
  disabled,
  onImported,
}: ZipImportCardProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<{
    message: string;
    field?: string;
  } | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  async function handleImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile || disabled) return;

    setIsUploading(true);
    setError(null);
    setSuccessMessage(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);

      const response = await fetch(
        `/api/internal/skills/${encodeURIComponent(slug)}/draft/import-zip`,
        {
          method: "POST",
          body: formData,
        },
      );

      let body: ZipImportResponseBody | null = null;
      try {
        body = (await response.json()) as ZipImportResponseBody;
      } catch {
        body = null;
      }

      if (!response.ok) {
        setError({
          message:
            body?.error?.message ??
            `ZIP import failed with status ${response.status}`,
          field: body?.error?.field,
        });
        return;
      }

      const fileCount =
        body?.draft?.fileCount ??
        (Array.isArray(body?.files) ? body.files.length : 0);

      await onImported(fileCount);
      setSelectedFile(null);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
      setSuccessMessage(
        `Replaced draft with ${fileCount} ${fileCount === 1 ? "file" : "files"} from ZIP.`,
      );
    } catch (uploadError) {
      setError({
        message:
          uploadError instanceof Error
            ? uploadError.message
            : "Network error while uploading ZIP",
      });
    } finally {
      setIsUploading(false);
    }
  }

  return (
    <Card size="sm">
      <CardHeader className="border-border border-b">
        <CardTitle className="flex items-center gap-2 text-sm">
          <FileArchive className="text-muted-foreground size-4" />
          Import ZIP (Full Replacement)
        </CardTitle>
        <CardDescription className="text-xs">
          Atomically replaces the entire draft file tree. Invalid archives
          (symlinks, path traversal, bad frontmatter, or case collisions) are
          rejected without modifying your current draft.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form
          onSubmit={handleImport}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <input
            ref={inputRef}
            type="file"
            accept=".zip,application/zip"
            disabled={disabled || isUploading}
            aria-label="Choose ZIP archive"
            onChange={(event) => {
              const file = event.target.files?.[0] ?? null;
              setSelectedFile(file);
              setError(null);
              setSuccessMessage(null);
            }}
            className="text-muted-foreground file:border-border file:bg-background file:text-foreground hover:file:bg-muted block w-full text-xs file:mr-3 file:rounded-md file:border file:px-2.5 file:py-1.5 file:text-xs file:font-medium disabled:pointer-events-none disabled:opacity-50"
          />
          <Button
            type="submit"
            size="sm"
            variant="outline"
            disabled={disabled || !selectedFile || isUploading}
            className="shrink-0"
          >
            <Upload className="size-3.5" />
            {isUploading ? "Importing…" : "Replace Draft from ZIP"}
          </Button>
        </form>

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

        {successMessage ? (
          <div
            className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
            role="status"
          >
            <CheckCircle2 className="size-3.5 shrink-0" />
            <span>{successMessage}</span>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
