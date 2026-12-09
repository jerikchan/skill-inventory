import { cn } from "cn";

type BadgeTone =
  | "neutral"
  | "active"
  | "archived"
  | "published"
  | "deprecated"
  | "draft"
  | "admin"
  | "owner"
  | "added"
  | "removed"
  | "modified";

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral:
    "border-border bg-muted/70 text-foreground/80 dark:bg-muted/50 dark:text-foreground/85",
  active:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  archived:
    "border-zinc-400/40 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  published: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  deprecated:
    "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  draft:
    "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300",
  admin: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  owner: "border-blue-500/30 bg-blue-500/10 text-blue-700 dark:text-blue-300",
  added:
    "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  removed: "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
  modified:
    "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-300",
};

export function StatusBadge({
  tone = "neutral",
  mono = false,
  className,
  children,
}: {
  tone?: BadgeTone;
  mono?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap",
        mono && "font-mono",
        TONE_CLASSES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
