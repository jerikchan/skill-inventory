"use client";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { AlertCircle, ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button, buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Separator } from "~/components/ui/separator";
import { authClient } from "~/server/better-auth/client";

type AuthMode = "sign-in" | "sign-up";

export function SignInForm({
  githubEnabled,
  nextPath,
  signedInEmail,
}: {
  readonly githubEnabled: boolean;
  readonly nextPath: string;
  readonly signedInEmail: string | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [mode, setMode] = useState<AuthMode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGithubLoading, setIsGithubLoading] = useState(false);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setError(null);
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError("Email address is required.");
      return;
    }

    if (mode === "sign-up") {
      const trimmedName = name.trim();
      if (!trimmedName) {
        setError("Name is required to create an account.");
        return;
      }
      if (password.length < 8) {
        setError("Password must be at least 8 characters long.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }

      setIsSubmitting(true);
      try {
        const result = await authClient.signUp.email({
          name: trimmedName,
          email: trimmedEmail,
          password,
        });
        if (result.error) {
          setError(
            result.error.message ??
              "Could not create account. Please check your details and try again.",
          );
          return;
        }
        queryClient.clear();
        router.push(nextPath);
        router.refresh();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : "Failed to create account.",
        );
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (!password) {
      setError("Password is required.");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authClient.signIn.email({
        email: trimmedEmail,
        password,
      });
      if (result.error) {
        setError(result.error.message ?? "Invalid email or password.");
        return;
      }
      queryClient.clear();
      router.push(nextPath);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to sign in.");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleGithubSignIn() {
    setError(null);
    setIsGithubLoading(true);
    try {
      const result = await authClient.signIn.social({
        provider: "github",
        callbackURL: nextPath,
      });
      if (result.error) {
        setError(
          result.error.message ?? "GitHub sign-in failed. Please try again.",
        );
        setIsGithubLoading(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "GitHub sign-in failed.");
      setIsGithubLoading(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 py-10">
      <div className="flex flex-col items-center gap-2 text-center">
        <Image
          src="/logo.svg"
          alt="Skillbox"
          width={40}
          height={40}
          className="rounded-lg"
          priority
        />
        <h1 className="text-xl font-semibold tracking-tight">Skillbox</h1>
        <p className="text-muted-foreground text-sm">
          Internal Agent Skill Registry
        </p>
      </div>

      {signedInEmail && (
        <div className="border-border bg-muted/40 flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-sm">
          <span className="text-muted-foreground truncate">
            Signed in as{" "}
            <span className="text-foreground font-mono">{signedInEmail}</span>
          </span>
          <Link
            href={nextPath}
            className={buttonVariants({ variant: "outline", size: "xs" })}
          >
            Continue
            <ArrowRight className="size-3" />
          </Link>
        </div>
      )}

      <Card>
        <CardHeader className="gap-3">
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="border-border bg-muted/60 grid grid-cols-2 rounded-lg border p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "sign-in"}
              onClick={() => switchMode("sign-in")}
              className={cn(
                "rounded-md py-1.5 text-sm font-medium transition-colors",
                mode === "sign-in"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "sign-up"}
              onClick={() => switchMode("sign-up")}
              className={cn(
                "rounded-md py-1.5 text-sm font-medium transition-colors",
                mode === "sign-up"
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Create account
            </button>
          </div>
          <div>
            <CardTitle>
              {mode === "sign-in"
                ? "Sign in with email"
                : "Create your account"}
            </CardTitle>
            <CardDescription className="mt-1">
              {mode === "sign-in"
                ? "Enter your credentials to browse, publish, and manage Skills."
                : "The first account on an empty instance automatically becomes Admin."}
            </CardDescription>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          {error && (
            <div
              role="alert"
              className="border-destructive/30 bg-destructive/10 text-destructive flex items-start gap-2 rounded-lg border px-3 py-2 text-sm"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            {mode === "sign-up" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="auth-name">Name</Label>
                <Input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Alex Chen"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="auth-email">Email</Label>
              <Input
                id="auth-email"
                type="email"
                autoComplete="email"
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="auth-password">Password</Label>
              <Input
                id="auth-password"
                type="password"
                autoComplete={
                  mode === "sign-in" ? "current-password" : "new-password"
                }
                placeholder={
                  mode === "sign-up" ? "At least 8 characters" : "••••••••"
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            {mode === "sign-up" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="auth-confirm-password">Confirm password</Label>
                <Input
                  id="auth-confirm-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repeat your password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>
            )}

            <Button
              type="submit"
              className="mt-1 w-full"
              disabled={isSubmitting || isGithubLoading}
            >
              {isSubmitting
                ? mode === "sign-in"
                  ? "Signing in..."
                  : "Creating account..."
                : mode === "sign-in"
                  ? "Sign in"
                  : "Create account"}
            </Button>
          </form>

          {githubEnabled && (
            <>
              <div className="relative flex items-center py-1">
                <Separator className="flex-1" />
                <span className="text-muted-foreground px-2.5 text-xs">or</span>
                <Separator className="flex-1" />
              </div>

              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={handleGithubSignIn}
                disabled={isSubmitting || isGithubLoading}
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  className="size-4 fill-current"
                >
                  <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                </svg>
                <span>
                  {isGithubLoading
                    ? "Redirecting to GitHub..."
                    : "Continue with GitHub"}
                </span>
              </Button>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
