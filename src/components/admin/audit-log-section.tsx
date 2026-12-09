"use client";

import {
  AlertCircle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  RotateCcw,
  ScrollText,
} from "lucide-react";
import { Fragment, useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Label } from "~/components/ui/label";
import { api } from "~/trpc/react";

const PAGE_SIZE = 20;

const TARGET_TYPE_OPTIONS = ["skill", "tag", "pat"] as const;

const ACTION_OPTIONS = [
  "skill.create",
  "skill.archive",
  "skill.delete",
  "skill.member.upsert",
  "skill.member.remove",
  "skill.tags.update",
  "draft.create",
  "draft.update",
  "draft.import_zip",
  "draft.takeover",
  "draft.discard",
  "version.publish",
  "version.deprecate",
  "channel.rollback",
  "tag.rename",
  "tag.merge",
  "tag.delete",
  "pat.create",
  "pat.revoke",
  "pat.admin_revoke",
] as const;

function formatJson(value: unknown): string {
  if (value === null || value === undefined) return "null";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return "[unserializable value]";
  }
}

export function AuditLogSection() {
  const [actionFilter, setActionFilter] = useState("");
  const [targetTypeFilter, setTargetTypeFilter] = useState("");
  const [page, setPage] = useState(1);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});

  const auditQuery = api.audit.listAll.useQuery({
    action: actionFilter || undefined,
    targetType: targetTypeFilter || undefined,
    page,
    limit: PAGE_SIZE,
  });

  const data = auditQuery.data;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  function toggleRow(id: number) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  return (
    <Card>
      <CardHeader className="border-border border-b">
        <CardTitle className="flex items-center gap-2 text-base">
          <ScrollText className="text-muted-foreground size-4" />
          Site-wide Audit Log
        </CardTitle>
        <CardDescription>
          Append-only record of all skill, draft, version, membership, tag, and
          PAT operations. Click any entry to inspect before/after JSON state.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="audit-target-type" className="text-xs">
              Target Type
            </Label>
            <select
              id="audit-target-type"
              value={targetTypeFilter}
              onChange={(event) => {
                setTargetTypeFilter(event.target.value);
                setPage(1);
              }}
              className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-8 rounded-lg border px-2.5 text-xs outline-none focus-visible:ring-3"
            >
              <option value="">All targets</option>
              {TARGET_TYPE_OPTIONS.map((targetType) => (
                <option key={targetType} value={targetType}>
                  {targetType}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="audit-action" className="text-xs">
              Action
            </Label>
            <select
              id="audit-action"
              value={actionFilter}
              onChange={(event) => {
                setActionFilter(event.target.value);
                setPage(1);
              }}
              className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-8 rounded-lg border px-2.5 font-mono text-xs outline-none focus-visible:ring-3"
            >
              <option value="">All actions</option>
              {ACTION_OPTIONS.map((action) => (
                <option key={action} value={action}>
                  {action}
                </option>
              ))}
            </select>
          </div>

          {actionFilter || targetTypeFilter ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setActionFilter("");
                setTargetTypeFilter("");
                setPage(1);
              }}
            >
              <RotateCcw className="size-3.5" />
              Clear filters
            </Button>
          ) : null}

          <div className="text-muted-foreground ml-auto font-mono text-xs">
            {data ? `${data.total} total entries` : ""}
          </div>
        </div>

        {auditQuery.isLoading ? (
          <div className="text-muted-foreground py-10 text-center text-sm">
            Loading audit logs…
          </div>
        ) : auditQuery.error ? (
          <div
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{auditQuery.error.message}</span>
          </div>
        ) : !data || data.items.length === 0 ? (
          <div className="border-border text-muted-foreground rounded-lg border border-dashed py-10 text-center text-sm">
            No audit log entries match the current filters.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-border text-muted-foreground border-b">
                    <th className="py-2.5 pr-3 font-medium">Timestamp</th>
                    <th className="py-2.5 pr-3 font-medium">Action</th>
                    <th className="py-2.5 pr-3 font-medium">Target</th>
                    <th className="py-2.5 pr-3 font-medium">Actor</th>
                    <th className="py-2.5 text-right font-medium">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {data.items.map((entry) => {
                    const isExpanded = Boolean(expandedIds[entry.id]);

                    return (
                      <Fragment key={entry.id}>
                        <tr className="hover:bg-muted/30 align-middle">
                          <td
                            className="text-muted-foreground py-2.5 pr-3 font-mono text-[11px] whitespace-nowrap"
                            title={entry.createdAt.toISOString()}
                          >
                            {entry.createdAt.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="border-border bg-muted/60 text-foreground inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium">
                              {entry.action}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="bg-muted text-muted-foreground mr-1.5 rounded px-1.5 py-0.5 font-mono text-[11px]">
                              {entry.targetType}
                            </span>
                            <span
                              className="text-foreground/85 font-mono text-[11px]"
                              title={entry.targetId}
                            >
                              {entry.targetId}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="text-foreground font-medium">
                              {entry.actorName}
                            </div>
                            <div className="text-muted-foreground text-[11px]">
                              {entry.actorEmail}
                            </div>
                          </td>
                          <td className="py-2.5 text-right">
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              aria-expanded={isExpanded}
                              onClick={() => toggleRow(entry.id)}
                            >
                              {isExpanded ? (
                                <>
                                  <ChevronUp className="size-3.5" />
                                  Hide
                                </>
                              ) : (
                                <>
                                  <ChevronDown className="size-3.5" />
                                  JSON
                                </>
                              )}
                            </Button>
                          </td>
                        </tr>

                        {isExpanded ? (
                          <tr className="bg-muted/20">
                            <td colSpan={5} className="p-3">
                              <div className="grid gap-3 md:grid-cols-2">
                                <div className="space-y-1">
                                  <div className="text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
                                    Before State
                                  </div>
                                  <pre className="border-border bg-background text-foreground max-h-64 overflow-auto rounded-lg border p-2.5 font-mono text-[11px] leading-relaxed">
                                    {formatJson(entry.beforeState)}
                                  </pre>
                                </div>
                                <div className="space-y-1">
                                  <div className="text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
                                    After State
                                  </div>
                                  <pre className="border-border bg-background text-foreground max-h-64 overflow-auto rounded-lg border p-2.5 font-mono text-[11px] leading-relaxed">
                                    {formatJson(entry.afterState)}
                                  </pre>
                                </div>
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="border-border text-muted-foreground flex items-center justify-between border-t pt-3 text-xs">
              <span>
                Page <span className="font-mono font-medium">{data.page}</span>{" "}
                of <span className="font-mono font-medium">{totalPages}</span>
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={page <= 1 || auditQuery.isFetching}
                  onClick={() => setPage((prev) => Math.max(1, prev - 1))}
                >
                  <ChevronLeft className="size-3.5" />
                  Previous
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={page >= totalPages || auditQuery.isFetching}
                  onClick={() =>
                    setPage((prev) => Math.min(totalPages, prev + 1))
                  }
                >
                  Next
                  <ChevronRight className="size-3.5" />
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
