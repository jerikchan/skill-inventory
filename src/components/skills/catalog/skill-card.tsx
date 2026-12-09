"use client";

import { ArrowUpRight, Clock, Tag, User } from "lucide-react";
import Link from "next/link";

import { formatDateShort } from "~/components/layout/format";
import { StatusBadge } from "~/components/layout/status-badge";
import { type RouterOutputs } from "~/trpc/react";

export type SkillCatalogItem = RouterOutputs["skill"]["list"]["items"][number];

export function SkillCard({
  skill,
  activeTag,
  onSelectTag,
}: {
  readonly skill: SkillCatalogItem;
  readonly activeTag: string | null;
  readonly onSelectTag: (tag: string) => void;
}) {
  const ownerSummary =
    skill.owners.length > 0
      ? skill.owners
          .slice(0, 2)
          .map((owner) => owner.name || owner.email)
          .join(", ") +
        (skill.owners.length > 2 ? ` +${skill.owners.length - 2}` : "")
      : null;

  return (
    <article className="group border-border bg-card hover:border-foreground/25 flex flex-col justify-between rounded-xl border p-4 transition-colors">
      <div className="flex flex-col gap-2.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <Link
              href={`/skills/${encodeURIComponent(skill.slug)}`}
              className="text-foreground hover:text-brand-blue inline-flex items-center gap-1 text-base font-semibold tracking-tight transition-colors"
            >
              <span className="truncate">{skill.displayName}</span>
              <ArrowUpRight className="text-muted-foreground size-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100" />
            </Link>
            <p className="text-muted-foreground mt-0.5 truncate font-mono text-xs">
              {skill.slug}
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
            {skill.latestVersion ? (
              <StatusBadge tone="published" mono>
                v{skill.latestVersion}
              </StatusBadge>
            ) : (
              <StatusBadge tone="draft">Draft only</StatusBadge>
            )}
            {skill.latestVersion && skill.hasDraft && (
              <StatusBadge tone="draft">Draft</StatusBadge>
            )}
            {skill.status === "archived" && (
              <StatusBadge tone="archived">archived</StatusBadge>
            )}
          </div>
        </div>

        <p className="text-muted-foreground line-clamp-2 min-h-[2.5rem] text-sm leading-5">
          {skill.description ? (
            skill.description
          ) : (
            <span className="italic">
              Unpublished skill — open draft to add description and publish.
            </span>
          )}
        </p>

        {skill.tags.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {skill.tags.map((tag) => {
              const isSelected = activeTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectTag(tag)}
                  className={
                    isSelected
                      ? "border-foreground/30 bg-foreground text-background inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors"
                      : "border-border bg-muted/60 text-muted-foreground hover:border-foreground/25 hover:text-foreground inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition-colors"
                  }
                >
                  <Tag className="size-2.5" />
                  <span>{tag}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="border-border/70 text-muted-foreground mt-4 flex items-center justify-between gap-2 border-t pt-3 text-xs">
        <div className="flex min-w-0 items-center gap-3">
          {ownerSummary && (
            <span className="inline-flex min-w-0 items-center gap-1 truncate">
              <User className="size-3 shrink-0" />
              <span className="truncate">{ownerSummary}</span>
            </span>
          )}
          <span className="inline-flex shrink-0 items-center gap-1">
            <Clock className="size-3" />
            <span>
              {formatDateShort(skill.latestPublishedAt ?? skill.updatedAt)}
            </span>
          </span>
        </div>

        <Link
          href={`/skills/${encodeURIComponent(skill.slug)}`}
          className="text-foreground/80 hover:text-brand-blue shrink-0 font-medium"
        >
          Inspect
        </Link>
      </div>
    </article>
  );
}
