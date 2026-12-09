"use client";

import { cn } from "cn";
import {
  AlertCircle,
  Archive,
  ChevronLeft,
  ChevronRight,
  Package,
  Plus,
  Search,
  Tag,
  User,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { AuthRequiredState } from "~/components/layout/auth-required-state";
import { Button, buttonVariants } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { api } from "~/trpc/react";
import { SkillCard } from "./skill-card";

const PAGE_SIZE = 12;

export function SkillCatalog({
  isAuthenticated,
  initialQuery = "",
  initialTag = null,
  initialOwner = "",
  initialIncludeArchived = false,
}: {
  readonly isAuthenticated: boolean;
  readonly initialQuery?: string;
  readonly initialTag?: string | null;
  readonly initialOwner?: string;
  readonly initialIncludeArchived?: boolean;
}) {
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery);
  const [ownerInput, setOwnerInput] = useState(initialOwner);
  const [debouncedOwner, setDebouncedOwner] = useState(initialOwner);
  const [selectedTag, setSelectedTag] = useState<string | null>(initialTag);
  const [includeArchived, setIncludeArchived] = useState(
    initialIncludeArchived,
  );
  const [page, setPage] = useState(1);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === debouncedQuery) return;
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput, debouncedQuery]);

  useEffect(() => {
    const trimmed = ownerInput.trim();
    if (trimmed === debouncedOwner) return;
    const timer = setTimeout(() => {
      setDebouncedOwner(trimmed);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [ownerInput, debouncedOwner]);

  const listQueryInput = {
    q: debouncedQuery || undefined,
    tag: selectedTag ?? undefined,
    owner: debouncedOwner || undefined,
    includeArchived,
    page,
    limit: PAGE_SIZE,
  };

  const skillsQuery = api.skill.list.useQuery(listQueryInput, {
    retry: (failureCount, error) => {
      if (error.data?.code === "UNAUTHORIZED") return false;
      return failureCount < 1;
    },
  });

  const tagsQuery = api.tag.listAll.useQuery(
    { limit: 50 },
    {
      retry: (failureCount, error) => {
        if (error.data?.code === "UNAUTHORIZED") return false;
        return failureCount < 1;
      },
    },
  );

  if (skillsQuery.error?.data?.code === "UNAUTHORIZED") {
    return <AuthRequiredState nextPath="/" />;
  }

  const total = skillsQuery.data?.total ?? 0;
  const items = skillsQuery.data?.items ?? [];
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasActiveFilters =
    debouncedQuery.length > 0 ||
    selectedTag !== null ||
    debouncedOwner.length > 0 ||
    includeArchived;

  function handleToggleTag(tag: string) {
    setSelectedTag((current) => (current === tag ? null : tag));
    setPage(1);
  }

  function handleClearFilters() {
    setSearchInput("");
    setDebouncedQuery("");
    setOwnerInput("");
    setDebouncedOwner("");
    setSelectedTag(null);
    setIncludeArchived(false);
    setPage(1);
  }

  const startIndex = total === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
  const endIndex = Math.min(total, page * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      <div className="border-border flex flex-col justify-between gap-4 border-b pb-5 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Skill Catalog
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Browse, search, and inspect versioned Agent Skill packages across
            the registry.
          </p>
        </div>

        {isAuthenticated && (
          <Link
            href="/skills/new"
            className={buttonVariants({ variant: "default" })}
          >
            <Plus className="size-4" />
            <span>New Skill</span>
          </Link>
        )}
      </div>

      <section
        aria-label="Search and filter skills"
        className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4"
      >
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_240px_auto]">
          <div className="relative">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <Input
              type="search"
              aria-label="Search skills"
              placeholder="Search by name, slug, or description..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="pr-8 pl-8"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchInput("");
                  setDebouncedQuery("");
                  setPage(1);
                }}
                className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div className="relative">
            <User className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <Input
              type="text"
              aria-label="Filter by owner"
              placeholder="Owner name or email..."
              value={ownerInput}
              onChange={(e) => setOwnerInput(e.target.value)}
              className="pr-8 pl-8"
            />
            {ownerInput && (
              <button
                type="button"
                aria-label="Clear owner filter"
                onClick={() => {
                  setOwnerInput("");
                  setDebouncedOwner("");
                  setPage(1);
                }}
                className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2 rounded p-0.5"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <label className="border-border bg-background text-foreground hover:bg-muted/50 inline-flex h-8 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm select-none">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => {
                setIncludeArchived(e.target.checked);
                setPage(1);
              }}
              className="accent-primary size-3.5 rounded"
            />
            <Archive className="text-muted-foreground size-3.5" />
            <span className="whitespace-nowrap">Show archived</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <span className="text-muted-foreground mr-1 inline-flex items-center gap-1 text-xs font-medium">
            <Tag className="size-3" />
            Tags:
          </span>

          <button
            type="button"
            onClick={() => {
              setSelectedTag(null);
              setPage(1);
            }}
            className={cn(
              "rounded-md border px-2 py-0.5 text-xs font-medium transition-colors",
              selectedTag === null
                ? "border-foreground/30 bg-foreground text-background"
                : "border-border bg-muted/50 text-muted-foreground hover:text-foreground",
            )}
          >
            All
          </button>

          {tagsQuery.isLoading ? (
            <span className="text-muted-foreground text-xs">
              Loading tags...
            </span>
          ) : tagsQuery.data && tagsQuery.data.length > 0 ? (
            tagsQuery.data.map((tag) => {
              const active = selectedTag === tag.name;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => handleToggleTag(tag.name)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs transition-colors",
                    active
                      ? "border-foreground/30 bg-foreground text-background"
                      : "border-border bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground",
                  )}
                >
                  <span>{tag.name}</span>
                  <span
                    className={cn(
                      "text-[10px]",
                      active ? "opacity-75" : "text-muted-foreground/70",
                    )}
                  >
                    {tag.skillCount}
                  </span>
                </button>
              );
            })
          ) : (
            <span className="text-muted-foreground text-xs">No tags yet</span>
          )}

          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handleClearFilters}
              className="text-muted-foreground ml-auto"
            >
              <X className="size-3" />
              <span>Reset filters</span>
            </Button>
          )}
        </div>
      </section>

      {skillsQuery.error && (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{skillsQuery.error.message}</span>
        </div>
      )}

      {skillsQuery.isLoading ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div
              key={index}
              className="border-border bg-muted/40 h-44 animate-pulse rounded-xl border"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="border-border bg-card/50 flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-16 text-center">
          <div className="border-border bg-muted/60 mb-3 flex size-10 items-center justify-center rounded-lg border">
            <Package className="text-muted-foreground size-5" />
          </div>
          <h2 className="text-base font-semibold">No skills found</h2>
          <p className="text-muted-foreground mt-1 max-w-md text-sm">
            {hasActiveFilters
              ? "No skills match your current search query or filter selection."
              : "The registry does not have any visible skills yet."}
          </p>
          <div className="mt-4 flex items-center gap-2">
            {hasActiveFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleClearFilters}
              >
                Clear filters
              </Button>
            )}
            {isAuthenticated && (
              <Link
                href="/skills/new"
                className={buttonVariants({ variant: "default", size: "sm" })}
              >
                <Plus className="size-3.5" />
                <span>Create a Skill</span>
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="text-muted-foreground flex items-center justify-between text-xs">
            <span>
              Showing{" "}
              <span className="text-foreground font-mono font-medium">
                {startIndex}–{endIndex}
              </span>{" "}
              of{" "}
              <span className="text-foreground font-mono font-medium">
                {total}
              </span>{" "}
              {total === 1 ? "skill" : "skills"}
            </span>
            {skillsQuery.isFetching && !skillsQuery.isLoading && (
              <span>Updating...</span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {items.map((skill) => (
              <SkillCard
                key={skill.id}
                skill={skill}
                activeTag={selectedTag}
                onSelectTag={handleToggleTag}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="border-border flex items-center justify-between border-t pt-4">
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
        </>
      )}
    </div>
  );
}
