"use client";

import { useState } from "react";
import { authClient } from "~/server/better-auth/client";
import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";

const empty = { name: "", slug: "", description: "", content: "" };

export function SkillDashboard() {
  const { data: session, isPending: authPending } = authClient.useSession();
  const utils = api.useUtils();
  const {
    data: skills = [],
    error,
    isPending,
  } = api.skill.list.useQuery(undefined, {
    enabled: !!session,
  });
  const [form, setForm] = useState(empty);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const save = api.skill.create.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      setForm(empty);
      setNotice("Draft saved successfully.");
    },
  });
  const update = api.skill.update.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      setEditing(null);
      setForm(empty);
      setNotice("Skill changes saved successfully.");
    },
  });
  const setStatus = api.skill.setStatus.useMutation({
    onSuccess: () => void utils.skill.list.invalidate(),
  });
  const remove = api.skill.delete.useMutation({
    onSuccess: () => void utils.skill.list.invalidate(),
  });

  if (authPending)
    return (
      <main className="mx-auto flex min-h-screen max-w-5xl items-center px-6">
        <p role="status" className="text-muted-foreground">
          Checking your session…
        </p>
      </main>
    );
  if (!session)
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 px-6 py-12">
        <div>
          <p className="text-muted-foreground text-sm font-medium tracking-widest uppercase">
            Internal tools
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight">
            Skill Inventory
          </h1>
        </div>
        <p className="text-muted-foreground">
          Use a local email account to try the management flow. No GitHub OAuth
          setup is needed.
        </p>
        <form
          className="space-y-3"
          onSubmit={async (event) => {
            event.preventDefault();
            setAuthBusy(true);
            setAuthError("");
            const result = await authClient.signIn.email({ email, password });
            if (result.error)
              setAuthError(result.error.message ?? "Sign in failed");
            setAuthBusy(false);
          }}
        >
          <div className="space-y-2">
            <Label htmlFor="auth-email">Email</Label>
            <Input
              id="auth-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="auth-password">Password</Label>
            <Input
              id="auth-password"
              type="password"
              autoComplete="current-password"
              minLength={8}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          {authError && (
            <p role="alert" className="text-destructive text-sm">
              {authError}
            </p>
          )}
          <div className="flex gap-3">
            <Button className="flex-1" disabled={authBusy}>
              Sign in
            </Button>
            <Button
              className="flex-1"
              type="button"
              variant="outline"
              disabled={authBusy}
              onClick={async () => {
                setAuthBusy(true);
                setAuthError("");
                const result = await authClient.signUp.email({
                  name: email.split("@")[0] ?? "Demo User",
                  email,
                  password,
                });
                if (result.error)
                  setAuthError(result.error.message ?? "Registration failed");
                setAuthBusy(false);
              }}
            >
              Create account
            </Button>
          </div>
        </form>
      </main>
    );

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError("");
    const slug = form.slug.trim();
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setFormError(
        "Use lowercase letters and numbers separated by single hyphens.",
      );
      return;
    }
    if (editing) update.mutate({ id: editing, data: form });
    else save.mutate(form);
  }

  return (
    <main className="mx-auto min-h-screen max-w-7xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12">
      <header className="mb-10 flex flex-wrap items-center justify-between gap-4 border-b pb-6">
        <div>
          <p className="text-muted-foreground text-xs font-semibold tracking-[0.18em] uppercase">
            Internal tools
          </p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Skill Inventory
          </h1>
          <p className="text-muted-foreground mt-2 max-w-xl text-sm">
            Create, review, and publish reusable instructions for your team.
          </p>
        </div>
        <Button variant="outline" onClick={() => void authClient.signOut()}>
          Sign out
        </Button>
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(340px,0.9fr)]">
        <section className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-semibold tracking-tight">
                Your skills
              </h2>
              <p className="text-muted-foreground mt-1 text-sm">
                {skills.length} {skills.length === 1 ? "skill" : "skills"} in
                your inventory
              </p>
            </div>
            <Button
              onClick={() => {
                setEditing(null);
                setForm(empty);
              }}
            >
              New skill
            </Button>
          </div>
          {error && (
            <div
              role="alert"
              className="border-destructive/30 bg-destructive/5 rounded-lg border p-4 text-sm"
            >
              <p className="font-medium">Skills couldn’t be loaded</p>
              <p className="text-muted-foreground mt-1">
                Check your connection and try again.
              </p>
              <Button
                className="mt-3"
                size="sm"
                variant="outline"
                onClick={() => void utils.skill.list.invalidate()}
              >
                Try again
              </Button>
            </div>
          )}
          <div className="space-y-3">
            {isPending && (
              <div role="status" className="rounded-xl border p-8 text-center">
                <p className="font-medium">Loading your skills…</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  This usually takes a moment.
                </p>
              </div>
            )}
            {skills.map((skill) => (
              <Card key={skill.id}>
                <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                  <button
                    type="button"
                    aria-label={`Edit ${skill.name}`}
                    className="focus-visible:outline-ring min-w-0 flex-1 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-offset-4"
                    onClick={() => {
                      setNotice("");
                      setFormError("");
                      setEditing(skill.id);
                      setForm({
                        name: skill.name,
                        slug: skill.slug,
                        description: skill.description,
                        content: skill.content,
                      });
                    }}
                  >
                    <span className="block truncate font-medium">
                      {skill.name}
                    </span>
                    <span className="text-muted-foreground mt-1 block truncate text-xs">
                      /{skill.slug}
                    </span>
                    <span className="text-muted-foreground mt-2 line-clamp-2 block text-sm">
                      {skill.description || "No description added."}
                    </span>
                  </button>
                  <div className="flex shrink-0 items-center justify-between gap-2 border-t pt-3 sm:justify-end sm:border-0 sm:pt-0">
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium ${skill.status === "published" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}
                    >
                      {skill.status}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={setStatus.isPending}
                      aria-label={`${skill.status === "published" ? "Unpublish" : "Publish"} ${skill.name}`}
                      onClick={() =>
                        setStatus.mutate({
                          id: skill.id,
                          status:
                            skill.status === "published"
                              ? "draft"
                              : "published",
                        })
                      }
                    >
                      {skill.status === "published" ? "Unpublish" : "Publish"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={remove.isPending}
                      aria-label={`Delete ${skill.name}`}
                      onClick={() => {
                        if (window.confirm(`Delete “${skill.name}”?`))
                          remove.mutate({ id: skill.id });
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
            {!isPending && !skills.length && !error && (
              <div className="rounded-xl border border-dashed p-8 text-center sm:p-10">
                <p className="font-medium">Your inventory is ready</p>
                <p className="text-muted-foreground mt-1 text-sm">
                  Create your first skill to give your team reusable
                  instructions.
                </p>
                <Button
                  className="mt-4"
                  variant="outline"
                  onClick={() => document.getElementById("name")?.focus()}
                >
                  Create your first skill
                </Button>
              </div>
            )}
          </div>
        </section>
        <Card className="h-fit lg:sticky lg:top-6">
          <CardHeader>
            <CardTitle>{editing ? "Edit skill" : "Create a skill"}</CardTitle>
            <p className="text-muted-foreground mt-1 text-sm">
              {editing
                ? "Update the details and instructions below."
                : "Add a name and clear instructions. New skills are saved as drafts."}
            </p>
          </CardHeader>
          <CardContent>
            <form className="space-y-5" onSubmit={submit}>
              <div className="space-y-2">
                <Label htmlFor="name">Name</Label>
                <Input
                  id="name"
                  required
                  maxLength={120}
                  autoComplete="off"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="slug">Slug</Label>
                <Input
                  id="slug"
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  value={form.slug}
                  onChange={(e) => setForm({ ...form, slug: e.target.value })}
                  placeholder="code-review"
                />
                <p className="text-muted-foreground text-xs">
                  Use lowercase letters, numbers, and single hyphens.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Input
                  id="description"
                  maxLength={500}
                  value={form.description}
                  onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                  }
                />
                <p className="text-muted-foreground text-xs">
                  A short summary helps teammates find the right skill.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="content">Markdown content</Label>
                <textarea
                  id="content"
                  required
                  className="bg-background min-h-64 w-full rounded-md border px-3 py-2 font-mono text-sm"
                  aria-describedby="content-help"
                  value={form.content}
                  onChange={(e) =>
                    setForm({ ...form, content: e.target.value })
                  }
                  placeholder="# Instructions"
                />
                <p id="content-help" className="text-muted-foreground text-xs">
                  Markdown is supported. Include context, steps, and expected
                  output.
                </p>
              </div>
              <Button
                className="w-full"
                type="submit"
                disabled={save.isPending || update.isPending}
              >
                {save.isPending || update.isPending
                  ? "Saving…"
                  : editing
                    ? "Save changes"
                    : "Save draft"}
              </Button>
              {notice && (
                <p
                  role="status"
                  className="text-sm text-emerald-700 dark:text-emerald-300"
                >
                  {notice}
                </p>
              )}
              {(Boolean(formError) ||
                Boolean(save.error) ||
                Boolean(update.error)) && (
                <p role="alert" className="text-destructive text-sm">
                  {formError ?? save.error?.message ?? update.error?.message}
                </p>
              )}
              {editing && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setEditing(null);
                    setForm(empty);
                    setFormError("");
                  }}
                >
                  Cancel editing
                </Button>
              )}
            </form>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
