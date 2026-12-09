"use client";

import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Plus,
  ShieldOff,
  Terminal,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { api, type RouterOutputs } from "~/trpc/react";

type PatRecord = RouterOutputs["pat"]["listMine"][number];
type ExpiryOption = "30" | "90" | "365" | "never";

interface CreatedTokenState {
  token: string;
  record: PatRecord;
}

function resolveExpiryValue(option: ExpiryOption): 30 | 90 | 365 | null {
  if (option === "never") return null;
  if (option === "30") return 30;
  if (option === "365") return 365;
  return 90;
}

function getTokenStatus(
  record: PatRecord,
  nowMs: number,
): "active" | "expired" | "revoked" {
  if (record.revokedAt !== null) return "revoked";
  if (record.expiresAt !== null && record.expiresAt.getTime() <= nowMs) {
    return "expired";
  }
  return "active";
}

function formatDate(date: Date | null, fallback = "—"): string {
  if (!date) return fallback;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function PatSettingsClient() {
  const utils = api.useUtils();
  const tokensQuery = api.pat.listMine.useQuery();

  const [name, setName] = useState("");
  const [expiry, setExpiry] = useState<ExpiryOption>("90");
  const [formError, setFormError] = useState<string | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [createdToken, setCreatedToken] = useState<CreatedTokenState | null>(
    null,
  );
  const [copiedTarget, setCopiedTarget] = useState<"token" | "curl" | null>(
    null,
  );
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);

  const createMutation = api.pat.create.useMutation({
    onSuccess: async (result) => {
      setFormError(null);
      setCreatedToken(result);
      setName("");
      setExpiry("90");
      await utils.pat.listMine.invalidate();
    },
    onError: (error) => {
      setFormError(error.message || "Failed to create personal access token");
    },
  });

  const revokeMutation = api.pat.revoke.useMutation({
    onSuccess: async () => {
      setRevokeError(null);
      setConfirmRevokeId(null);
      await utils.pat.listMine.invalidate();
    },
    onError: (error) => {
      setRevokeError(error.message || "Failed to revoke personal access token");
    },
  });

  async function copyToClipboard(text: string, target: "token" | "curl") {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(target);
      window.setTimeout(() => {
        setCopiedTarget((current) => (current === target ? null : current));
      }, 2000);
    } catch {
      setCopiedTarget(null);
    }
  }

  function handleCreateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setFormError("Token name is required.");
      return;
    }
    setFormError(null);
    createMutation.mutate({
      name: trimmed,
      expiresInDays: resolveExpiryValue(expiry),
    });
  }

  const [mountedNowMs] = useState(() => Date.now());
  const nowMs =
    tokensQuery.dataUpdatedAt > 0 ? tokensQuery.dataUpdatedAt : mountedNowMs;
  const curlExample = createdToken
    ? `curl -H "Authorization: Bearer ${createdToken.token}" /api/v1/skills`
    : "";

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-border space-y-1.5 border-b pb-5">
        <nav
          aria-label="Breadcrumb"
          className="text-muted-foreground flex items-center gap-1.5 text-xs"
        >
          <Link href="/" className="hover:text-foreground">
            Registry
          </Link>
          <span>/</span>
          <span>Settings</span>
          <span>/</span>
          <span className="text-foreground font-medium">
            Personal Access Tokens
          </span>
        </nav>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-foreground text-xl font-semibold tracking-tight">
              Personal Access Tokens
            </h1>
            <p className="text-muted-foreground mt-1 text-sm">
              Create read-only credentials (
              <span className="font-mono text-xs">skbox_pat_...</span>) for
              internal plugins, scripts, and agents calling{" "}
              <span className="font-mono text-xs">/api/v1</span>. PATs cannot
              modify skills, drafts, or settings.
            </p>
          </div>
        </div>
      </div>

      {createdToken ? (
        <Card className="border-amber-500/40 ring-amber-500/30">
          <CardHeader className="border-b border-amber-500/20 bg-amber-500/10">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700 dark:text-amber-300" />
                <div>
                  <CardTitle className="text-sm text-amber-900 dark:text-amber-200">
                    Token created: {createdToken.record.name}
                  </CardTitle>
                  <CardDescription className="mt-0.5 text-xs text-amber-800/90 dark:text-amber-200/80">
                    Copy this token now. For your security, Skillbox only stores
                    its SHA-256 hash and will never display this value again.
                  </CardDescription>
                </div>
              </div>
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                aria-label="Dismiss token reveal"
                onClick={() => setCreatedToken(null)}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-muted-foreground text-xs">
                Personal Access Token (shown once)
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code className="border-border bg-muted/60 text-foreground block flex-1 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-xs font-medium select-all">
                  {createdToken.token}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyToClipboard(createdToken.token, "token")}
                  className="shrink-0"
                >
                  {copiedTarget === "token" ? (
                    <>
                      <Check className="size-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copy Token
                    </>
                  )}
                </Button>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-muted-foreground flex items-center gap-1.5 text-xs">
                <Terminal className="size-3.5" />
                Example read-only API request
              </Label>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <pre className="border-border bg-muted/40 text-foreground flex-1 overflow-x-auto rounded-lg border px-3 py-2 font-mono text-xs">
                  {curlExample}
                </pre>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => copyToClipboard(curlExample, "curl")}
                  className="shrink-0"
                >
                  {copiedTarget === "curl" ? (
                    <>
                      <Check className="size-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="size-3.5" />
                      Copy curl
                    </>
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader className="border-border border-b">
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="text-muted-foreground size-4" />
            Generate Read-Only PAT
          </CardTitle>
          <CardDescription>
            Choose a descriptive name and expiration period. Tokens expire
            automatically unless set to Never.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            onSubmit={handleCreateSubmit}
            className="grid gap-3 sm:grid-cols-[1fr_200px_auto] sm:items-end"
          >
            <div className="space-y-1.5">
              <Label htmlFor="pat-name" className="text-xs">
                Token Name
              </Label>
              <Input
                id="pat-name"
                value={name}
                maxLength={80}
                onChange={(event) => {
                  setName(event.target.value);
                  if (formError) setFormError(null);
                }}
                placeholder="e.g. CI Agent Read Token"
                disabled={createMutation.isPending}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pat-expiry" className="text-xs">
                Expiration
              </Label>
              <select
                id="pat-expiry"
                value={expiry}
                onChange={(event) =>
                  setExpiry(event.target.value as ExpiryOption)
                }
                disabled={createMutation.isPending}
                className="border-input bg-background focus-visible:border-ring focus-visible:ring-ring/50 h-8 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-3 disabled:opacity-50"
              >
                <option value="30">30 days</option>
                <option value="90">90 days (default)</option>
                <option value="365">365 days</option>
                <option value="never">Never</option>
              </select>
            </div>

            <Button
              type="submit"
              disabled={createMutation.isPending || name.trim().length === 0}
            >
              <Plus className="size-4" />
              {createMutation.isPending ? "Generating…" : "Generate Token"}
            </Button>
          </form>

          {formError ? (
            <div
              className="border-destructive/40 bg-destructive/10 text-destructive mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
              role="alert"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-border border-b">
          <CardTitle className="text-base">Your Access Tokens</CardTitle>
          <CardDescription>
            Last used timestamps are updated at most once every 5 minutes.
            Revoking a token takes effect immediately.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {revokeError ? (
            <div
              className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
              role="alert"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{revokeError}</span>
            </div>
          ) : null}

          {tokensQuery.isLoading ? (
            <div className="text-muted-foreground py-8 text-center text-sm">
              Loading tokens…
            </div>
          ) : tokensQuery.error ? (
            <div
              className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
              role="alert"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
              <span>{tokensQuery.error.message}</span>
            </div>
          ) : !tokensQuery.data || tokensQuery.data.length === 0 ? (
            <div className="border-border text-muted-foreground rounded-lg border border-dashed py-10 text-center text-sm">
              You have not created any personal access tokens yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-border text-muted-foreground border-b">
                    <th className="py-2.5 pr-4 font-medium">Name</th>
                    <th className="py-2.5 pr-4 font-medium">Prefix</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 pr-4 font-medium">Created</th>
                    <th className="py-2.5 pr-4 font-medium">Expires</th>
                    <th className="py-2.5 pr-4 font-medium">Last Used</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-border/70 divide-y">
                  {tokensQuery.data.map((record) => {
                    const status = getTokenStatus(record, nowMs);
                    const isConfirming = confirmRevokeId === record.id;

                    return (
                      <tr key={record.id} className="align-middle">
                        <td className="py-3 pr-4">
                          <div className="text-foreground font-medium">
                            {record.name}
                          </div>
                          <div className="text-muted-foreground font-mono text-[11px]">
                            {record.id}
                          </div>
                        </td>
                        <td className="text-muted-foreground py-3 pr-4 font-mono">
                          {record.tokenPrefix}…
                        </td>
                        <td className="py-3 pr-4">
                          {status === "active" ? (
                            <span className="inline-flex rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              Active
                            </span>
                          ) : status === "expired" ? (
                            <span className="inline-flex rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                              Expired
                            </span>
                          ) : (
                            <span className="border-destructive/30 bg-destructive/10 text-destructive inline-flex rounded-md border px-2 py-0.5 text-[11px] font-medium">
                              Revoked
                            </span>
                          )}
                        </td>
                        <td className="text-muted-foreground py-3 pr-4 whitespace-nowrap">
                          {formatDate(record.createdAt)}
                        </td>
                        <td className="text-muted-foreground py-3 pr-4 whitespace-nowrap">
                          {record.expiresAt
                            ? formatDate(record.expiresAt)
                            : "Never"}
                        </td>
                        <td className="text-muted-foreground py-3 pr-4 whitespace-nowrap">
                          {formatDate(record.lastUsedAt, "Never")}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          {record.revokedAt !== null ? (
                            <span className="text-muted-foreground text-[11px]">
                              Revoked {formatDate(record.revokedAt)}
                            </span>
                          ) : isConfirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="xs"
                                variant="destructive"
                                disabled={revokeMutation.isPending}
                                onClick={() =>
                                  revokeMutation.mutate({ tokenId: record.id })
                                }
                              >
                                {revokeMutation.isPending
                                  ? "Revoking…"
                                  : "Confirm"}
                              </Button>
                              <Button
                                type="button"
                                size="xs"
                                variant="ghost"
                                disabled={revokeMutation.isPending}
                                onClick={() => setConfirmRevokeId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              size="xs"
                              variant="destructive"
                              onClick={() => {
                                setRevokeError(null);
                                setConfirmRevokeId(record.id);
                              }}
                            >
                              <ShieldOff className="size-3" />
                              Revoke
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
