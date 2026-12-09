"use client";

import { AlertCircle, CheckCircle2, ShieldOff } from "lucide-react";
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

type RevokedPatRecord = RouterOutputs["pat"]["adminRevoke"];

export function AdminPatRevocationSection() {
  const [tokenId, setTokenId] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [revokedRecord, setRevokedRecord] = useState<RevokedPatRecord | null>(
    null,
  );

  const adminRevokeMutation = api.pat.adminRevoke.useMutation({
    onSuccess: (record) => {
      setErrorMessage(null);
      setRevokedRecord(record);
      setTokenId("");
    },
    onError: (error) => {
      setRevokedRecord(null);
      setErrorMessage(error.message || "Failed to revoke PAT");
    },
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = tokenId.trim();
    if (!trimmed) {
      setErrorMessage("Enter a PAT UUID to revoke.");
      return;
    }
    setErrorMessage(null);
    setRevokedRecord(null);
    adminRevokeMutation.mutate({ tokenId: trimmed });
  }

  return (
    <Card>
      <CardHeader className="border-border border-b">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldOff className="text-muted-foreground size-4" />
          Admin PAT Revocation
        </CardTitle>
        <CardDescription>
          Immediately revoke any user&apos;s personal access token by its token
          UUID. Revocation is recorded in the site-wide audit log as{" "}
          <span className="font-mono text-xs">pat.admin_revoke</span>.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <form
          onSubmit={handleSubmit}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <div className="max-w-md flex-1 space-y-1.5">
            <Label htmlFor="admin-revoke-token-id" className="text-xs">
              Token ID (UUID)
            </Label>
            <Input
              id="admin-revoke-token-id"
              value={tokenId}
              onChange={(event) => {
                setTokenId(event.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="00000000-0000-0000-0000-000000000000"
              disabled={adminRevokeMutation.isPending}
              className="font-mono"
            />
          </div>

          <Button
            type="submit"
            variant="destructive"
            disabled={
              adminRevokeMutation.isPending || tokenId.trim().length === 0
            }
          >
            <ShieldOff className="size-4" />
            {adminRevokeMutation.isPending ? "Revoking…" : "Revoke PAT"}
          </Button>
        </form>

        {errorMessage ? (
          <div
            className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
            role="alert"
          >
            <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        {revokedRecord ? (
          <div
            className="space-y-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-3 text-xs text-emerald-800 dark:text-emerald-200"
            role="status"
          >
            <div className="flex items-center gap-2 font-medium">
              <CheckCircle2 className="size-4 shrink-0" />
              <span>Personal access token revoked.</span>
            </div>
            <div className="grid gap-1 pl-6 font-mono text-[11px] opacity-90 sm:grid-cols-2">
              <div>Name: {revokedRecord.name}</div>
              <div>Prefix: {revokedRecord.tokenPrefix}…</div>
              <div>Token ID: {revokedRecord.id}</div>
              <div>Owner User ID: {revokedRecord.userId}</div>
              {revokedRecord.revokedAt ? (
                <div className="sm:col-span-2">
                  Revoked At: {revokedRecord.revokedAt.toLocaleString()}
                </div>
              ) : null}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
