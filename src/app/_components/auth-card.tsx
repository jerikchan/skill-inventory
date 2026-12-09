"use client";

import { useState } from "react";
import { authClient } from "~/server/better-auth/client";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { GitHubSignIn } from "./github-sign-in";

interface AuthCardProps {
  title?: string;
  description?: string;
}

export function AuthCard({
  title = "Sign in to Dashboard",
  description = "Sign in with your email account or GitHub to publish and manage team skills.",
}: AuthCardProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);

  return (
    <div className="install-card-glow rounded-2xl border border-white/80 p-6 backdrop-blur-xl dark:border-white/10 sm:p-8">
      <div className="mb-6">
        <p className="text-xs font-semibold tracking-[0.18em] text-[var(--brand-blue-ink)] uppercase">
          Skill Inventory
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>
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
          <p role="alert" className="text-sm text-destructive">
            {authError}
          </p>
        )}
        <div className="flex gap-3 pt-1">
          <Button
            className="flex-1 rounded-full bg-[var(--brand-blue)] text-white hover:bg-[var(--brand-blue)]/90"
            disabled={authBusy}
          >
            Sign in
          </Button>
          <Button
            className="flex-1 rounded-full"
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
      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-border" />
        <span className="text-xs text-muted-foreground">or</span>
        <div className="h-px flex-1 bg-border" />
      </div>
      <GitHubSignIn />
    </div>
  );
}
