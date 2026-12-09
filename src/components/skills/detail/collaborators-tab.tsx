"use client";

import { AlertCircle, Trash2, UserPlus, Users } from "lucide-react";
import { useState } from "react";

import { StatusBadge } from "~/components/layout/status-badge";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { api } from "~/trpc/react";

type MemberRole = "owner" | "collaborator";

export function CollaboratorsTab({
  slug,
  currentUserId,
  isOwnerOrAdmin,
}: {
  readonly slug: string;
  readonly currentUserId: string | null;
  readonly isOwnerOrAdmin: boolean;
}) {
  const utils = api.useUtils();
  const [targetEmail, setTargetEmail] = useState("");
  const [targetRole, setTargetRole] = useState<MemberRole>("collaborator");
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingUserId, setPendingUserId] = useState<string | null>(null);

  const membersQuery = api.member.list.useQuery({ slug });

  const upsertMutation = api.member.upsert.useMutation({
    onSuccess: async () => {
      setActionError(null);
      setTargetEmail("");
      setPendingUserId(null);
      await Promise.all([
        utils.member.list.invalidate({ slug }),
        utils.skill.getBySlug.invalidate({ slug, includeDraft: true }),
        utils.audit.listBySkill.invalidate({ slug }),
      ]);
    },
    onError: (err) => {
      setPendingUserId(null);
      setActionError(err.message);
    },
  });

  const removeMutation = api.member.remove.useMutation({
    onSuccess: async () => {
      setActionError(null);
      setPendingUserId(null);
      await Promise.all([
        utils.member.list.invalidate({ slug }),
        utils.skill.getBySlug.invalidate({ slug, includeDraft: true }),
        utils.audit.listBySkill.invalidate({ slug }),
      ]);
    },
    onError: (err) => {
      setPendingUserId(null);
      setActionError(err.message);
    },
  });

  function handleAddMember(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setActionError(null);

    const trimmedEmail = targetEmail.trim();
    if (!trimmedEmail) {
      setActionError("Please enter a user email address.");
      return;
    }

    upsertMutation.mutate({
      slug,
      targetEmail: trimmedEmail,
      role: targetRole,
    });
  }

  function handleChangeRole(userId: string, role: MemberRole) {
    setActionError(null);
    setPendingUserId(userId);
    upsertMutation.mutate({
      slug,
      targetUserId: userId,
      role,
    });
  }

  function handleRemoveMember(userId: string) {
    setActionError(null);
    setPendingUserId(userId);
    removeMutation.mutate({
      slug,
      targetUserId: userId,
    });
  }

  const members = membersQuery.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      {isOwnerOrAdmin && (
        <form
          onSubmit={handleAddMember}
          className="border-border bg-card flex flex-col gap-3 rounded-xl border p-4"
        >
          <div className="flex items-center gap-2 text-sm font-semibold">
            <UserPlus className="text-muted-foreground size-4" />
            <span>Add or update collaborator</span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_180px_auto] sm:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="member-email">User email</Label>
              <Input
                id="member-email"
                type="email"
                placeholder="teammate@company.com"
                value={targetEmail}
                onChange={(e) => {
                  setTargetEmail(e.target.value);
                  setActionError(null);
                }}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="member-role">Role</Label>
              <select
                id="member-role"
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value as MemberRole)}
                className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-8 rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-3"
              >
                <option value="collaborator">Collaborator</option>
                <option value="owner">Owner</option>
              </select>
            </div>

            <Button
              type="submit"
              disabled={upsertMutation.isPending && pendingUserId === null}
            >
              {upsertMutation.isPending && pendingUserId === null
                ? "Saving..."
                : "Add member"}
            </Button>
          </div>
        </form>
      )}

      {(actionError ?? membersQuery.error?.message) && (
        <div
          role="alert"
          className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-4 py-3 text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{actionError ?? membersQuery.error?.message}</span>
        </div>
      )}

      <div className="border-border bg-card overflow-hidden rounded-xl border">
        <div className="border-border flex items-center justify-between border-b px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Users className="text-muted-foreground size-4" />
            <span>Skill Members ({members.length})</span>
          </div>
          <span className="text-muted-foreground text-xs">
            Active skills require at least one Owner
          </span>
        </div>

        {membersQuery.isLoading ? (
          <div className="p-6">
            <div className="bg-muted/40 h-24 animate-pulse rounded-lg" />
          </div>
        ) : members.length === 0 ? (
          <div className="text-muted-foreground px-4 py-10 text-center text-sm">
            No members listed.
          </div>
        ) : (
          <ul className="divide-border divide-y">
            {members.map((member) => {
              const isCurrentUser = currentUserId === member.userId;
              const isBusy = pendingUserId === member.userId;
              const initials = (member.name || member.email)
                .slice(0, 2)
                .toUpperCase();

              return (
                <li
                  key={member.userId}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="border-border bg-muted text-foreground flex size-8 shrink-0 items-center justify-center rounded-full border font-mono text-xs font-medium">
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-foreground truncate text-sm font-medium">
                          {member.name}
                        </span>
                        {isCurrentUser && (
                          <span className="text-muted-foreground text-xs">
                            (you)
                          </span>
                        )}
                      </div>
                      <div className="text-muted-foreground truncate font-mono text-xs">
                        {member.email}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {isOwnerOrAdmin ? (
                      <>
                        <select
                          aria-label={`Role for ${member.email}`}
                          value={member.role}
                          disabled={isBusy}
                          onChange={(e) =>
                            handleChangeRole(
                              member.userId,
                              e.target.value as MemberRole,
                            )
                          }
                          className="border-input bg-background text-foreground focus-visible:border-ring focus-visible:ring-ring/50 h-7 rounded-md border px-2 font-mono text-xs outline-none focus-visible:ring-3 disabled:opacity-50"
                        >
                          <option value="owner">owner</option>
                          <option value="collaborator">collaborator</option>
                        </select>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          disabled={isBusy}
                          onClick={() => handleRemoveMember(member.userId)}
                        >
                          <Trash2 className="size-3" />
                          <span>Remove</span>
                        </Button>
                      </>
                    ) : (
                      <StatusBadge
                        tone={member.role === "owner" ? "owner" : "neutral"}
                        mono
                      >
                        {member.role}
                      </StatusBadge>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
