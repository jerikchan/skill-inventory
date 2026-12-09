"use client";

import { AlertCircle, Plus, Tag, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { api } from "~/trpc/react";

const MAX_TAGS_PER_SKILL = 10;

export function TagsEditor({
  slug,
  tags,
  canEdit,
}: {
  readonly slug: string;
  readonly tags: readonly string[];
  readonly canEdit: boolean;
}) {
  const utils = api.useUtils();
  const [inputValue, setInputValue] = useState("");
  const [isFocused, setIsFocused] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedQuery = inputValue.trim().toLowerCase();

  const suggestionsQuery = api.tag.listAll.useQuery(
    {
      query: normalizedQuery || undefined,
      limit: 20,
    },
    {
      enabled: canEdit && isFocused,
    },
  );

  const setTagsMutation = api.tag.setSkillTags.useMutation({
    onSuccess: async () => {
      setError(null);
      await Promise.all([
        utils.skill.getBySlug.invalidate({ slug, includeDraft: true }),
        utils.tag.listAll.invalidate(),
        utils.skill.list.invalidate(),
        utils.audit.listBySkill.invalidate({ slug }),
      ]);
    },
    onError: (err) => {
      setError(err.message);
    },
  });

  const existingSet = new Set(tags);
  const suggestions = (suggestionsQuery.data ?? []).filter(
    (item) => !existingSet.has(item.name),
  );

  function saveTags(nextTags: string[]) {
    setError(null);
    setTagsMutation.mutate({
      slug,
      tagNames: nextTags,
    });
  }

  function handleAddTag(raw: string) {
    const normalized = raw.trim().toLowerCase();
    if (!normalized) return;

    if (existingSet.has(normalized)) {
      setInputValue("");
      setError(null);
      return;
    }

    if (tags.length >= MAX_TAGS_PER_SKILL) {
      setError(`A skill can have at most ${MAX_TAGS_PER_SKILL} tags.`);
      return;
    }

    setInputValue("");
    saveTags([...tags, normalized]);
  }

  function handleRemoveTag(tagToRemove: string) {
    saveTags(tags.filter((tag) => tag !== tagToRemove));
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-muted-foreground mr-1 inline-flex items-center gap-1 text-xs font-medium">
          <Tag className="size-3" />
          Tags
        </span>

        {tags.length === 0 && !canEdit && (
          <span className="text-muted-foreground text-xs">None</span>
        )}

        {tags.map((tag) => (
          <span
            key={tag}
            className="border-border bg-muted/60 text-foreground inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-xs"
          >
            <Link
              href={`/?tag=${encodeURIComponent(tag)}`}
              className="hover:text-brand-blue"
            >
              {tag}
            </Link>
            {canEdit && (
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                disabled={setTagsMutation.isPending}
                onClick={() => handleRemoveTag(tag)}
                className="text-muted-foreground hover:bg-muted hover:text-foreground ml-0.5 rounded p-0.5 transition-colors disabled:opacity-50"
              >
                <X className="size-3" />
              </button>
            )}
          </span>
        ))}

        {canEdit && (
          <div className="relative">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                handleAddTag(inputValue);
              }}
              className="flex items-center gap-1"
            >
              <Input
                type="text"
                aria-label="Add tag"
                placeholder="Add tag..."
                value={inputValue}
                maxLength={32}
                disabled={setTagsMutation.isPending}
                onFocus={() => setIsFocused(true)}
                onBlur={() => {
                  setTimeout(() => setIsFocused(false), 150);
                }}
                onChange={(e) => {
                  setInputValue(e.target.value);
                  setError(null);
                }}
                className="h-7 w-36 font-mono text-xs"
              />
              <Button
                type="submit"
                variant="outline"
                size="xs"
                disabled={setTagsMutation.isPending || !normalizedQuery}
              >
                <Plus className="size-3" />
                <span>Add</span>
              </Button>
            </form>

            {isFocused && suggestions.length > 0 && (
              <div
                role="listbox"
                aria-label="Tag suggestions"
                className="border-border bg-popover absolute top-full left-0 z-20 mt-1 max-h-48 w-52 overflow-y-auto rounded-lg border p-1 shadow-md"
              >
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion.id}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      handleAddTag(suggestion.name);
                    }}
                    className="text-popover-foreground hover:bg-muted flex w-full items-center justify-between rounded-md px-2 py-1 text-left font-mono text-xs"
                  >
                    <span className="truncate">{suggestion.name}</span>
                    <span className="text-muted-foreground text-[10px]">
                      {suggestion.skillCount}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive inline-flex w-fit items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs"
        >
          <AlertCircle className="size-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
