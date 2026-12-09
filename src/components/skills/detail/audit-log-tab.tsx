"use client";

import { AlertCircle, ChevronLeft, ChevronRight, History } from "lucide-react";
import { useState } from "react";

import { formatDateTime } from "~/components/layout/format";
import { StatusBadge } from "~/components/layout/status-badge";
import { Button } from "~/components/ui/button";
import { api } from "~/trpc/react";

const PAGE_SIZE = 15;

function actionBadgeTone(action: string) {
  if (
    action.includes("delete") ||
    action.includes("discard") ||
    action.includes("remove")
  ) {
    return "removed" as const;
  }
  if (action.includes("publish") || action.includes("create")) {
    return "published" as const;
  }
  if (action.includes("archive") || action.includes("deprecate")) {
    return "deprecated" as const;
  }
  return "neutral" as const;
}

function formatJsonState(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function AuditLogTab({ slug }: { readonly slug: string }) {
  const [page, setPage] = useState(1);

  const auditQuery = api.audit.listBySkill.useQuery({
    slug,
    page,
    limit: PAGE_SIZE,
  });

  const items = auditQuery.data?.items ?? [];
  const total = auditQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  if (auditQuery.error) {
    return (
      <div
        role="alert"
        className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span>{auditQuery.error.message}</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="border-border bg-card overflow-hidden rounded-xl border">
        <div className="border-border flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <History className="text-muted-foreground size-4" />
            <span>Skill Audit Log ({total})</span>
          </div>
          <span className="text-muted-foreground text-xs">
            Append-only activity history
          </span>
        </div>

        {auditQuery.isLoading ? (
          <div className="p-6">
            <div className="bg-muted/40 h-36 animate-pulse rounded-lg" />
          </div>
        ) : items.length === 0 ? (
          <div className="text-muted-foreground px-4 py-10 text-center text-sm">
            No audit events recorded for this skill yet.
          </div>
        ) : (
          <ul className="divide-border divide-y">
            {items.map((event) => {
              const hasBefore =
                event.beforeState !== null && event.beforeState !== undefined;
              const hasAfter =
                event.afterState !== null && event.afterState !== undefined;

              return (
                <li
                  key={event.id}
                  className="flex flex-col gap-2.5 px-4 py-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge tone={actionBadgeTone(event.action)} mono>
                        {event.action}
                      </StatusBadge>
                      <span className="text-foreground text-sm font-medium">
                        {event.actorName}
                      </span>
                      <span className="text-muted-foreground font-mono text-xs">
                        {event.actorEmail}
                      </span>
                    </div>

                    <time
                      dateTime={new Date(event.createdAt).toISOString()}
                      title={new Date(event.createdAt).toISOString()}
                      className="text-muted-foreground font-mono text-xs"
                    >
                      {formatDateTime(event.createdAt)}
                    </time>
                  </div>

                  {(hasBefore || hasAfter) && (
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                      {hasBefore && (
                        <div className="border-border bg-muted/25 overflow-hidden rounded-lg border">
                          <div className="border-border/70 text-muted-foreground border-b px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider uppercase">
                            Before
                          </div>
                          <pre className="text-foreground/85 max-h-40 overflow-auto p-2.5 font-mono text-[11px] leading-4">
                            {formatJsonState(event.beforeState)}
                          </pre>
                        </div>
                      )}
                      {hasAfter && (
                        <div className="border-border bg-muted/25 overflow-hidden rounded-lg border">
                          <div className="border-border/70 text-muted-foreground border-b px-2.5 py-1 font-mono text-[10px] font-semibold tracking-wider uppercase">
                            After
                          </div>
                          <pre className="text-foreground/85 max-h-40 overflow-auto p-2.5 font-mono text-[11px] leading-4">
                            {formatJsonState(event.afterState)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-between">
          <span className="text-muted-foreground font-mono text-xs">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              <ChevronLeft className="size-4" />
              <span>Previous</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() =>
                setPage((current) => Math.min(totalPages, current + 1))
              }
            >
              <span>Next</span>
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
