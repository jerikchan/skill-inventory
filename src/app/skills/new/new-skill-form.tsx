"use client";

import { cn } from "cn";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  FileCode2,
  FileUp,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { formatBytes } from "~/components/layout/format";
import { Button, buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { api } from "~/trpc/react";

type CreationMode = "template" | "zip";

interface ImportZipErrorPayload {
  error?: {
    code?: string;
    message?: string;
    field?: string;
  };
}

function slugifyDisplayName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function buildStarterSkillMarkdown(slug: string, displayName: string): string {
  const safeSlug = slug || "my-skill";
  const safeTitle = displayName.trim() || safeSlug;
  return `---
name: ${safeSlug}
description: Concise description of what ${safeTitle} does and when an agent should use it.
---

# ${safeTitle}

## Purpose

Describe the workflow, inputs, and expected output for this Skill.

## Instructions

1. Outline the key steps the agent should follow.
2. Document any scripts in \`scripts/\` or references in \`references/\`.
`;
}

function syncFrontmatterName(content: string, nextSlug: string): string {
  if (!nextSlug) return content;
  return content.replace(
    /^(---\r?\n[\s\S]*?^name:[ \t]*)([^\r\n]*)/m,
    `$1${nextSlug}`,
  );
}

export function NewSkillForm() {
  const router = useRouter();
  const utils = api.useUtils();

  const [mode, setMode] = useState<CreationMode>("template");
  const [displayName, setDisplayName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [skillMd, setSkillMd] = useState(() =>
    buildStarterSkillMarkdown("my-skill", "My Skill"),
  );
  const [skillMdTouched, setSkillMdTouched] = useState(false);

  const [zipFile, setZipFile] = useState<File | null>(null);
  const [createdSlugForZipRetry, setCreatedSlugForZipRetry] = useState<
    string | null
  >(null);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const createSkillMutation = api.skill.create.useMutation();

  function handleDisplayNameChange(value: string) {
    setDisplayName(value);
    if (!slugTouched) {
      const derived = slugifyDisplayName(value);
      setSlug(derived);
      if (!skillMdTouched) {
        setSkillMd(
          buildStarterSkillMarkdown(derived || "my-skill", value || "My Skill"),
        );
      } else {
        setSkillMd((current) => syncFrontmatterName(current, derived));
      }
    } else if (!skillMdTouched) {
      setSkillMd(
        buildStarterSkillMarkdown(slug || "my-skill", value || "My Skill"),
      );
    }
  }

  function handleSlugChange(value: string) {
    setSlugTouched(true);
    setSlug(value);
    if (createdSlugForZipRetry && value.trim() !== createdSlugForZipRetry) {
      setCreatedSlugForZipRetry(null);
    }
    if (!skillMdTouched) {
      setSkillMd(
        buildStarterSkillMarkdown(
          value.trim() || "my-skill",
          displayName || "My Skill",
        ),
      );
    } else {
      setSkillMd((current) => syncFrontmatterName(current, value.trim()));
    }
  }

  async function uploadZipToDraft(targetSlug: string, file: File) {
    const formData = new FormData();
    formData.append("file", file);

    const response = await fetch(
      `/api/internal/skills/${encodeURIComponent(targetSlug)}/draft/import-zip`,
      {
        method: "POST",
        body: formData,
      },
    );

    if (!response.ok) {
      let message = `ZIP import failed (HTTP ${response.status}).`;
      let field: string | null = null;
      try {
        const payload = (await response.json()) as ImportZipErrorPayload;
        if (payload.error?.message) {
          message = payload.error.message;
        }
        if (payload.error?.field) {
          field = payload.error.field;
        }
      } catch {
        // Keep fallback HTTP status error message.
      }
      return { ok: false as const, message, field };
    }

    return { ok: true as const };
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setErrorField(null);

    const trimmedSlug = slug.trim();
    const trimmedName = displayName.trim();

    if (!trimmedName) {
      setErrorMessage("Display name is required.");
      setErrorField("displayName");
      return;
    }

    if (!trimmedSlug) {
      setErrorMessage("Slug is required.");
      setErrorField("slug");
      return;
    }

    if (mode === "zip" && !zipFile) {
      setErrorMessage("Please select a .zip archive to import.");
      setErrorField("file");
      return;
    }

    setIsSubmitting(true);
    try {
      if (mode === "template") {
        const created = await createSkillMutation.mutateAsync({
          slug: trimmedSlug,
          displayName: trimmedName,
          files: [
            {
              path: "SKILL.md",
              mode: "0644",
              content: skillMd,
              encoding: "utf8",
            },
          ],
        });
        await utils.skill.list.invalidate();
        router.push(`/skills/${encodeURIComponent(created.skill.slug)}/draft`);
        return;
      }

      let targetSlug = createdSlugForZipRetry;
      if (!targetSlug) {
        const created = await createSkillMutation.mutateAsync({
          slug: trimmedSlug,
          displayName: trimmedName,
        });
        targetSlug = created.skill.slug;
        setCreatedSlugForZipRetry(targetSlug);
        await utils.skill.list.invalidate();
      }

      if (!zipFile) return;

      const zipResult = await uploadZipToDraft(targetSlug, zipFile);
      if (!zipResult.ok) {
        setErrorMessage(zipResult.message);
        setErrorField(zipResult.field);
        return;
      }

      router.push(`/skills/${encodeURIComponent(targetSlug)}/draft`);
    } catch (error) {
      const trpcErr = error as {
        message?: string;
        data?: { field?: string | null };
      };
      setErrorMessage(
        trpcErr.message ?? "Failed to create skill. Please check your inputs.",
      );
      setErrorField(trpcErr.data?.field ?? null);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/"
          className="text-muted-foreground hover:text-foreground inline-flex w-fit items-center gap-1.5 text-xs font-medium"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Catalog</span>
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">
          Create a new Skill
        </h1>
        <p className="text-muted-foreground text-sm">
          Register a Skill slug and initialize its first draft from a starter{" "}
          <code className="bg-muted rounded px-1 py-0.5 font-mono text-xs">
            SKILL.md
          </code>{" "}
          template or a ZIP package.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Skill Identity & Starter Content</CardTitle>
          <CardDescription>
            You will automatically become an Owner of this Skill and be taken to
            the Draft Workbench after creation.
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="flex flex-col gap-5">
            {errorMessage && (
              <div
                role="alert"
                className="border-destructive/30 bg-destructive/10 text-destructive flex flex-col gap-2.5 rounded-lg border px-3.5 py-3 text-sm"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-4 shrink-0" />
                  <div className="flex flex-col gap-0.5">
                    <span className="font-medium">
                      {errorField
                        ? `Validation error (${errorField})`
                        : "Error"}
                    </span>
                    <span>{errorMessage}</span>
                  </div>
                </div>

                {createdSlugForZipRetry && (
                  <div className="border-destructive/20 text-foreground flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
                    <span>
                      Skill{" "}
                      <code className="bg-background/80 rounded px-1 py-0.5 font-mono">
                        {createdSlugForZipRetry}
                      </code>{" "}
                      was created with a starter draft. You can choose a fixed
                      ZIP and retry here, or open the Draft Workbench directly.
                    </span>
                    <Link
                      href={`/skills/${encodeURIComponent(createdSlugForZipRetry)}/draft`}
                      className={buttonVariants({
                        variant: "outline",
                        size: "xs",
                      })}
                    >
                      <span>Open Draft Workbench</span>
                      <ArrowRight className="size-3" />
                    </Link>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="skill-display-name">Display name</Label>
                <Input
                  id="skill-display-name"
                  type="text"
                  placeholder="Release Notes Writer"
                  maxLength={120}
                  value={displayName}
                  onChange={(e) => handleDisplayNameChange(e.target.value)}
                  disabled={Boolean(createdSlugForZipRetry)}
                  required
                />
                <p className="text-muted-foreground text-xs">
                  Human-readable name shown in the catalog (max 120 chars).
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor="skill-slug">Slug</Label>
                <Input
                  id="skill-slug"
                  type="text"
                  placeholder="release-notes-writer"
                  maxLength={64}
                  value={slug}
                  onChange={(e) => handleSlugChange(e.target.value)}
                  disabled={Boolean(createdSlugForZipRetry)}
                  className="font-mono text-sm"
                  required
                />
                <p className="text-muted-foreground text-xs">
                  Lowercase letters, digits, and single hyphens only (max 64
                  chars). Must match <code className="font-mono">SKILL.md</code>{" "}
                  frontmatter <code className="font-mono">name</code>.
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <Label>Initialization method</Label>
              <div
                role="tablist"
                aria-label="Creation method"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "template"}
                  onClick={() => {
                    setMode("template");
                    setErrorMessage(null);
                    setErrorField(null);
                  }}
                  disabled={Boolean(createdSlugForZipRetry)}
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors disabled:opacity-60",
                    mode === "template"
                      ? "border-foreground/35 bg-muted/60 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/30 hover:text-foreground",
                  )}
                >
                  <FileCode2 className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <div className="text-foreground text-sm font-medium">
                      Starter template
                    </div>
                    <div className="text-muted-foreground text-xs">
                      Edit YAML frontmatter and Markdown body directly
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "zip"}
                  onClick={() => {
                    setMode("zip");
                    setErrorMessage(null);
                    setErrorField(null);
                  }}
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border p-3 text-left transition-colors",
                    mode === "zip"
                      ? "border-foreground/35 bg-muted/60 text-foreground"
                      : "border-border bg-background text-muted-foreground hover:bg-muted/30 hover:text-foreground",
                  )}
                >
                  <FileUp className="mt-0.5 size-4 shrink-0" />
                  <div>
                    <div className="text-foreground text-sm font-medium">
                      Upload ZIP package
                    </div>
                    <div className="text-muted-foreground text-xs">
                      Import a full Skill directory tree from a .zip file
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {mode === "template" ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="skill-md-editor">
                    Starter <code className="font-mono">SKILL.md</code>
                  </Label>
                  <span className="text-muted-foreground font-mono text-[11px]">
                    mode 0644 · UTF-8
                  </span>
                </div>
                <textarea
                  id="skill-md-editor"
                  rows={14}
                  value={skillMd}
                  onChange={(e) => {
                    setSkillMdTouched(true);
                    setSkillMd(e.target.value);
                  }}
                  spellCheck={false}
                  className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 w-full rounded-lg border p-3 font-mono text-xs leading-5 outline-none focus-visible:ring-3"
                />
                <p className="text-muted-foreground text-xs">
                  Frontmatter must include{" "}
                  <code className="font-mono">name</code> matching the slug and
                  a non-empty <code className="font-mono">description</code>.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <Label htmlFor="skill-zip-upload">Skill archive (.zip)</Label>
                <label
                  htmlFor="skill-zip-upload"
                  className="border-border bg-muted/30 hover:border-foreground/30 hover:bg-muted/50 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-4 py-8 text-center transition-colors"
                >
                  <Upload className="text-muted-foreground size-5" />
                  {zipFile ? (
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-foreground font-mono text-sm font-medium">
                        {zipFile.name}
                      </span>
                      <span className="text-muted-foreground font-mono text-xs">
                        {formatBytes(zipFile.size)} · Click to choose another
                        file
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center gap-0.5">
                      <span className="text-foreground text-sm font-medium">
                        Choose a .zip archive
                      </span>
                      <span className="text-muted-foreground text-xs">
                        Up to 10 MiB upload (5 MiB uncompressed, max 200 files,
                        root SKILL.md required)
                      </span>
                    </div>
                  )}
                  <input
                    id="skill-zip-upload"
                    type="file"
                    accept=".zip,application/zip"
                    className="sr-only"
                    onChange={(e) => {
                      const nextFile = e.target.files?.[0] ?? null;
                      setZipFile(nextFile);
                    }}
                  />
                </label>
              </div>
            )}

            <div className="border-border flex items-center justify-end gap-2 border-t pt-4">
              <Link href="/" className={buttonVariants({ variant: "outline" })}>
                Cancel
              </Link>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting
                  ? mode === "zip"
                    ? "Creating & importing ZIP..."
                    : "Creating Skill..."
                  : createdSlugForZipRetry
                    ? "Retry ZIP import"
                    : mode === "zip"
                      ? "Create & import ZIP"
                      : "Create Skill"}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
