"use client";

import { cn } from "cn";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileText,
  Folder,
  FolderOpen,
  Terminal,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { formatBytes } from "~/components/layout/format";
import { StatusBadge } from "~/components/layout/status-badge";
import { Button, buttonVariants } from "~/components/ui/button";
import { api } from "~/trpc/react";

interface FileListEntry {
  readonly path: string;
  readonly mode: "0644" | "0755";
  readonly sizeBytes: number;
  readonly sha256: string;
}

interface TreeDirNode {
  readonly kind: "dir";
  readonly name: string;
  readonly path: string;
  readonly children: TreeNode[];
}

interface TreeFileNode {
  readonly kind: "file";
  readonly name: string;
  readonly path: string;
  readonly file: FileListEntry;
}

type TreeNode = TreeDirNode | TreeFileNode;

function buildFileTree(files: readonly FileListEntry[]): TreeNode[] {
  const root: TreeNode[] = [];

  for (const file of files) {
    const segments = file.path.split("/");
    let currentLevel = root;
    let currentPath = "";

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i]!;
      currentPath = currentPath ? `${currentPath}/${segment}` : segment;
      const isLast = i === segments.length - 1;

      if (isLast) {
        currentLevel.push({
          kind: "file",
          name: segment,
          path: file.path,
          file,
        });
      } else {
        let dirNode = currentLevel.find(
          (node): node is TreeDirNode =>
            node.kind === "dir" && node.name === segment,
        );
        if (!dirNode) {
          dirNode = {
            kind: "dir",
            name: segment,
            path: currentPath,
            children: [],
          };
          currentLevel.push(dirNode);
        }
        currentLevel = dirNode.children;
      }
    }
  }

  function sortNodes(nodes: TreeNode[]): TreeNode[] {
    nodes.sort((a, b) => {
      if (a.kind !== b.kind) {
        return a.kind === "dir" ? -1 : 1;
      }
      if (a.kind === "file" && a.path === "SKILL.md") return -1;
      if (b.kind === "file" && b.path === "SKILL.md") return 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.kind === "dir") {
        sortNodes(node.children);
      }
    }
    return nodes;
  }

  return sortNodes(root);
}

function stripYamlFrontmatter(markdown: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/.exec(markdown);
  if (!match) return markdown;
  return markdown.slice(match[0].length);
}

function isSafeHref(href: string | undefined): boolean {
  if (!href) return false;
  const trimmed = href.trim().toLowerCase();
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("mailto:") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("#")
  ) {
    return true;
  }
  return false;
}

function FileTreeItem({
  node,
  depth,
  selectedPath,
  collapsedDirs,
  onToggleDir,
  onSelectFile,
}: {
  readonly node: TreeNode;
  readonly depth: number;
  readonly selectedPath: string | null;
  readonly collapsedDirs: ReadonlySet<string>;
  readonly onToggleDir: (dirPath: string) => void;
  readonly onSelectFile: (filePath: string) => void;
}) {
  if (node.kind === "dir") {
    const isCollapsed = collapsedDirs.has(node.path);
    return (
      <div>
        <button
          type="button"
          onClick={() => onToggleDir(node.path)}
          style={{ paddingLeft: `${depth * 14 + 8}px` }}
          className="text-foreground/85 hover:bg-muted/70 flex w-full items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs font-medium"
        >
          {isCollapsed ? (
            <ChevronRight className="text-muted-foreground size-3.5 shrink-0" />
          ) : (
            <ChevronDown className="text-muted-foreground size-3.5 shrink-0" />
          )}
          {isCollapsed ? (
            <Folder className="text-muted-foreground size-3.5 shrink-0" />
          ) : (
            <FolderOpen className="text-muted-foreground size-3.5 shrink-0" />
          )}
          <span className="truncate font-mono">{node.name}</span>
        </button>
        {!isCollapsed && (
          <div className="flex flex-col gap-0.5">
            {node.children.map((child) => (
              <FileTreeItem
                key={child.path}
                node={child}
                depth={depth + 1}
                selectedPath={selectedPath}
                collapsedDirs={collapsedDirs}
                onToggleDir={onToggleDir}
                onSelectFile={onSelectFile}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  const isSelected = selectedPath === node.path;
  const isExecutable = node.file.mode === "0755";
  const isMarkdown = node.name.toLowerCase().endsWith(".md");

  return (
    <button
      type="button"
      onClick={() => onSelectFile(node.path)}
      style={{ paddingLeft: `${depth * 14 + 12}px` }}
      className={cn(
        "flex w-full items-center justify-between gap-2 rounded-md py-1.5 pr-2 text-left text-xs transition-colors",
        isSelected
          ? "bg-muted text-foreground font-medium"
          : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
      )}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        {isExecutable ? (
          <Terminal className="size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        ) : isMarkdown ? (
          <FileText className="size-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
        ) : (
          <FileCode2 className="text-muted-foreground size-3.5 shrink-0" />
        )}
        <span className="truncate font-mono">{node.name}</span>
      </span>

      <span className="flex shrink-0 items-center gap-1.5">
        <span
          className={cn(
            "rounded border px-1 py-0 font-mono text-[10px] leading-4",
            isExecutable
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "border-border bg-background text-muted-foreground",
          )}
        >
          {node.file.mode}
        </span>
        <span className="text-muted-foreground w-14 text-right font-mono text-[10px]">
          {formatBytes(node.file.sizeBytes)}
        </span>
      </span>
    </button>
  );
}

function FrontmatterSummary({
  frontmatter,
}: {
  readonly frontmatter: Record<string, unknown>;
}) {
  const entries = Object.entries(frontmatter).filter(
    ([, value]) => value !== undefined && value !== null && value !== "",
  );
  if (entries.length === 0) return null;

  return (
    <div className="border-border bg-muted/35 mb-5 rounded-lg border p-3">
      <div className="text-muted-foreground mb-2 text-[11px] font-semibold tracking-wider uppercase">
        SKILL.md Frontmatter
      </div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-xs sm:grid-cols-[140px_1fr]">
        {entries.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground font-mono">{key}</dt>
            <dd className="text-foreground min-w-0 font-mono break-words">
              {typeof value === "string" ? value : JSON.stringify(value)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function CodeBlockWithLines({ content }: { readonly content: string }) {
  const lines = content.split("\n");
  return (
    <div className="bg-muted/20 overflow-x-auto font-mono text-xs leading-5">
      <table className="w-full border-collapse">
        <tbody>
          {lines.map((line, idx) => (
            <tr key={idx} className="hover:bg-muted/40">
              <td className="border-border/60 text-muted-foreground/70 w-12 border-r px-3 py-0.5 text-right text-[11px] select-none">
                {idx + 1}
              </td>
              <td className="text-foreground px-3 py-0.5 whitespace-pre">
                {line || " "}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function FilesViewer({
  slug,
  selectedRef,
  hasDraft,
  canEdit,
}: {
  readonly slug: string;
  readonly selectedRef: string | null;
  readonly hasDraft: boolean;
  readonly canEdit: boolean;
}) {
  const isDraftFallback = selectedRef === null && hasDraft;

  const manifestQuery = api.skill.getVersionManifest.useQuery(
    { slug, ref: selectedRef ?? "" },
    { enabled: selectedRef !== null },
  );

  const draftQuery = api.skill.getDraft.useQuery(
    { slug },
    { enabled: isDraftFallback },
  );

  const files: readonly FileListEntry[] = useMemo(() => {
    if (selectedRef !== null) {
      return manifestQuery.data?.files ?? [];
    }
    return (
      draftQuery.data?.files.map((file) => ({
        path: file.path,
        mode: file.mode,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
      })) ?? []
    );
  }, [selectedRef, manifestQuery.data, draftQuery.data]);

  const frontmatter: Record<string, unknown> | null = useMemo(() => {
    if (selectedRef !== null) {
      return manifestQuery.data?.frontmatter ?? null;
    }
    return draftQuery.data?.draft.frontmatter ?? null;
  }, [selectedRef, manifestQuery.data, draftQuery.data]);

  const defaultPath = useMemo(() => {
    if (files.some((file) => file.path === "SKILL.md")) return "SKILL.md";
    return files[0]?.path ?? null;
  }, [files]);

  const [userSelectedPath, setUserSelectedPath] = useState<string | null>(null);
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(
    () => new Set(),
  );
  const [viewMode, setViewMode] = useState<"rendered" | "raw">("rendered");
  const [copied, setCopied] = useState(false);

  const activePath =
    userSelectedPath && files.some((file) => file.path === userSelectedPath)
      ? userSelectedPath
      : defaultPath;

  const fileQuery = api.skill.getVersionFile.useQuery(
    {
      slug,
      ref: selectedRef ?? "",
      path: activePath ?? "",
    },
    {
      enabled: selectedRef !== null && activePath !== null,
    },
  );

  const tree = useMemo(() => buildFileTree(files), [files]);

  const activeFileData = useMemo(() => {
    if (selectedRef !== null) {
      return fileQuery.data ?? null;
    }
    if (!activePath || !draftQuery.data) return null;
    const match = draftQuery.data.files.find((f) => f.path === activePath);
    if (!match) return null;
    return {
      path: match.path,
      mode: match.mode,
      sizeBytes: match.sizeBytes,
      sha256: match.sha256,
      content: match.content,
      encoding: match.encoding,
      isBinary: match.isBinary,
    };
  }, [selectedRef, fileQuery.data, activePath, draftQuery.data]);

  function toggleDir(dirPath: string) {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) {
        next.delete(dirPath);
      } else {
        next.add(dirPath);
      }
      return next;
    });
  }

  async function handleCopyContent(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in insecure context.
    }
  }

  if (selectedRef === null && !hasDraft) {
    return (
      <div className="border-border bg-card rounded-xl border border-dashed p-10 text-center">
        <p className="text-foreground text-sm font-medium">
          No published versions or active draft available.
        </p>
        {canEdit && (
          <Link
            href={`/skills/${encodeURIComponent(slug)}/draft`}
            className={cn(
              buttonVariants({ variant: "default", size: "sm" }),
              "mt-4",
            )}
          >
            Open Draft Workbench
          </Link>
        )}
      </div>
    );
  }

  const listLoading =
    selectedRef !== null ? manifestQuery.isLoading : draftQuery.isLoading;
  const listError =
    selectedRef !== null ? manifestQuery.error : draftQuery.error;

  if (listError) {
    return (
      <div
        role="alert"
        className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span>{listError.message}</span>
      </div>
    );
  }

  if (listLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr]">
        <div className="border-border bg-muted/40 h-72 animate-pulse rounded-xl border" />
        <div className="border-border bg-muted/40 h-96 animate-pulse rounded-xl border" />
      </div>
    );
  }

  const isSkillMd = activePath === "SKILL.md";
  const isMarkdownFile = Boolean(activePath?.toLowerCase().endsWith(".md"));
  const canRenderMarkdown =
    isMarkdownFile && activeFileData !== null && !activeFileData.isBinary;
  const showRendered = canRenderMarkdown && viewMode === "rendered";

  return (
    <div className="flex flex-col gap-3">
      {isDraftFallback && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-3.5 py-2.5 text-xs text-indigo-900 dark:text-indigo-200">
          <span>
            Previewing unpublished draft files. Publish a version from the Draft
            Workbench to make this Skill available via{" "}
            <code className="font-mono">/api/v1</code>.
          </span>
          {canEdit && (
            <Link
              href={`/skills/${encodeURIComponent(slug)}/draft`}
              className={buttonVariants({ variant: "outline", size: "xs" })}
            >
              Open Draft Workbench
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[290px_1fr]">
        <aside
          aria-label="Package files"
          className="border-border bg-card flex flex-col overflow-hidden rounded-xl border"
        >
          <div className="border-border flex items-center justify-between border-b px-3 py-2.5">
            <span className="text-foreground text-xs font-semibold tracking-tight">
              Files ({files.length})
            </span>
            <span className="text-muted-foreground font-mono text-[11px]">
              {formatBytes(
                files.reduce((sum, file) => sum + file.sizeBytes, 0),
              )}
            </span>
          </div>
          <div className="flex max-h-[600px] flex-col gap-0.5 overflow-y-auto p-1.5">
            {tree.map((node) => (
              <FileTreeItem
                key={node.path}
                node={node}
                depth={0}
                selectedPath={activePath}
                collapsedDirs={collapsedDirs}
                onToggleDir={toggleDir}
                onSelectFile={(path) => {
                  setUserSelectedPath(path);
                  setViewMode(
                    path.toLowerCase().endsWith(".md") ? "rendered" : "raw",
                  );
                }}
              />
            ))}
          </div>
        </aside>

        <section
          aria-label="File content viewer"
          className="border-border bg-card flex min-w-0 flex-col overflow-hidden rounded-xl border"
        >
          {!activePath ? (
            <div className="text-muted-foreground p-10 text-center text-sm">
              Select a file from the tree to inspect its contents.
            </div>
          ) : selectedRef !== null && fileQuery.isLoading ? (
            <div className="bg-muted/30 h-80 animate-pulse" />
          ) : selectedRef !== null && fileQuery.error ? (
            <div
              role="alert"
              className="border-destructive/30 bg-destructive/10 text-destructive m-4 flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{fileQuery.error.message}</span>
            </div>
          ) : activeFileData ? (
            <>
              <div className="border-border bg-muted/30 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-foreground truncate font-mono text-xs font-semibold">
                    {activeFileData.path}
                  </span>
                  <StatusBadge
                    tone={activeFileData.mode === "0755" ? "active" : "neutral"}
                    mono
                  >
                    {activeFileData.mode}
                  </StatusBadge>
                  <span className="text-muted-foreground font-mono text-[11px]">
                    {formatBytes(activeFileData.sizeBytes)}
                  </span>
                  <span
                    className="text-muted-foreground hidden font-mono text-[11px] sm:inline"
                    title={`SHA-256: ${activeFileData.sha256}`}
                  >
                    sha256:{activeFileData.sha256.slice(0, 12)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {canRenderMarkdown && (
                    <div className="border-border bg-background inline-flex rounded-md border p-0.5">
                      <button
                        type="button"
                        onClick={() => setViewMode("rendered")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium transition-colors",
                          viewMode === "rendered"
                            ? "bg-muted text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Eye className="size-3" />
                        <span>Rendered</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setViewMode("raw")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-medium transition-colors",
                          viewMode === "raw"
                            ? "bg-muted text-foreground"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <Code2 className="size-3" />
                        <span>Raw</span>
                      </button>
                    </div>
                  )}

                  {!activeFileData.isBinary && (
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => handleCopyContent(activeFileData.content)}
                    >
                      {copied ? (
                        <>
                          <Check className="size-3 text-emerald-600" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="size-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </Button>
                  )}

                  {selectedRef !== null && (
                    <a
                      href={`/api/v1/skills/${encodeURIComponent(slug)}/versions/${encodeURIComponent(selectedRef)}/files/${activeFileData.path
                        .split("/")
                        .map(encodeURIComponent)
                        .join("/")}`}
                      download={activeFileData.path.split("/").pop()}
                      className={buttonVariants({
                        variant: "outline",
                        size: "xs",
                      })}
                    >
                      <Download className="size-3" />
                      <span>Raw</span>
                    </a>
                  )}
                </div>
              </div>

              {activeFileData.isBinary ? (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
                  <FileCode2 className="text-muted-foreground size-8" />
                  <p className="text-sm font-medium">
                    Binary file preview unavailable
                  </p>
                  <p className="text-muted-foreground font-mono text-xs">
                    {formatBytes(activeFileData.sizeBytes)} · sha256:
                    {activeFileData.sha256}
                  </p>
                </div>
              ) : showRendered ? (
                <div className="p-5 sm:p-6">
                  {isSkillMd && frontmatter && (
                    <FrontmatterSummary frontmatter={frontmatter} />
                  )}
                  <div className="skill-markdown">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ href, children }) => {
                          if (!isSafeHref(href)) {
                            return <span>{children}</span>;
                          }
                          const isExternal =
                            (href?.startsWith("http://") ?? false) ||
                            (href?.startsWith("https://") ?? false);
                          return (
                            <a
                              href={href}
                              target={isExternal ? "_blank" : undefined}
                              rel={
                                isExternal
                                  ? "noopener noreferrer nofollow"
                                  : undefined
                              }
                            >
                              {children}
                            </a>
                          );
                        },
                      }}
                    >
                      {isSkillMd
                        ? stripYamlFrontmatter(activeFileData.content)
                        : activeFileData.content}
                    </ReactMarkdown>
                  </div>
                </div>
              ) : (
                <CodeBlockWithLines content={activeFileData.content} />
              )}
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
