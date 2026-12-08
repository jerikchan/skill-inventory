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
  const { data: skills = [], error, isPending } = api.skill.list.useQuery(undefined, {
    enabled: !!session,
  });
  const [form, setForm] = useState(empty);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [formError, setFormError] = useState("");
  const save = api.skill.create.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      setForm(empty);
    },
  });
  const update = api.skill.update.useMutation({
    onSuccess: () => {
      void utils.skill.list.invalidate();
      setEditing(null);
      setForm(empty);
    },
  });
  const setStatus = api.skill.setStatus.useMutation({
    onSuccess: () => void utils.skill.list.invalidate(),
  });
  const remove = api.skill.delete.useMutation({
    onSuccess: () => void utils.skill.list.invalidate(),
  });

  if (authPending)
    return <main className="mx-auto max-w-5xl p-10">Loading…</main>;
  if (!session)
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-6 p-6">
        <h1 className="text-3xl font-semibold">Skill Inventory</h1>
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
      setFormError("Use lowercase letters and numbers separated by single hyphens.");
      return;
    }
    if (editing) update.mutate({ id: editing, data: form });
    else save.mutate(form);
  }

  return (
    <main className="mx-auto grid min-h-screen max-w-6xl gap-8 p-6 lg:grid-cols-[1fr_1.2fr] lg:p-12">
      <section className="space-y-6">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-muted-foreground text-sm font-medium tracking-widest uppercase">
              Internal tools
            </p>
            <h1 className="mt-2 text-3xl font-semibold">Skill Inventory</h1>
          </div>
          <Button variant="outline" onClick={() => void authClient.signOut()}>
            Sign out
          </Button>
        </header>
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-xl font-semibold">Skills</h2>
            <p className="text-muted-foreground text-sm">
              {skills.length} reusable instructions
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
          <p role="alert" className="text-destructive text-sm">
            Could not load skills. Check your database connection.
          </p>
        )}
        <div className="space-y-3">
          {isPending && <p role="status" className="text-muted-foreground">Loading skills…</p>}
          {skills.map((skill) => (
            <Card key={skill.id}>
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <button
                  type="button"
                  aria-label={`Edit ${skill.name}`}
                  className="min-w-0 text-left"
                  onClick={() => {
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
                  <span className="text-muted-foreground block truncate text-sm">
                    /{skill.slug} · {skill.status}
                  </span>
                </button>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={setStatus.isPending}
                    onClick={() =>
                      setStatus.mutate({
                        id: skill.id,
                        status:
                          skill.status === "published" ? "draft" : "published",
                      })
                    }
                  >
                    {skill.status === "published" ? "Unpublish" : "Publish"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm(`Delete “${skill.name}”?`)) remove.mutate({ id: skill.id });
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
          {!isPending && !skills.length && !error && (
            <p className="text-muted-foreground rounded-lg border border-dashed p-8 text-center text-sm">
              No skills yet. Create the first one.
            </p>
          )}
        </div>
      </section>
      <Card className="h-fit">
        <CardHeader>
          <CardTitle>{editing ? "Edit skill" : "Create a skill"}</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={submit}>
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input
                id="name"
                required
                maxLength={120}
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
            </div>
            <div className="space-y-2">
              <Label htmlFor="content">Markdown content</Label>
              <textarea
                id="content"
                required
                className="bg-background min-h-64 w-full rounded-md border px-3 py-2 font-mono text-sm"
                value={form.content}
                onChange={(e) => setForm({ ...form, content: e.target.value })}
                placeholder="# Instructions"
              />
            </div>
            <Button
              className="w-full"
              type="submit"
              disabled={save.isPending || update.isPending}
            >
              {save.isPending || update.isPending ? "Saving…" : editing ? "Save changes" : "Save draft"}
            </Button>
            {(Boolean(formError) || Boolean(save.error) || Boolean(update.error)) && (
              <p role="alert" className="text-destructive text-sm">
                {formError ?? save.error?.message ?? update.error?.message}
              </p>
            )}
            {editing && <Button type="button" variant="outline" className="w-full" onClick={() => { setEditing(null); setForm(empty); setFormError(""); }}>Cancel editing</Button>}
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
