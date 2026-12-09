import { Lock, ShieldAlert } from "lucide-react";
import Link from "next/link";

import { AdminGovernancePanel } from "~/components/admin/admin-governance-panel";
import { buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { getSession } from "~/server/better-auth/server";

export default async function AdminPage() {
  const session = await getSession();

  if (!session?.user) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Lock className="text-muted-foreground size-4" />
              Sign in required
            </CardTitle>
            <CardDescription>
              Sign in with a global Admin account to access governance controls.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/sign-in" className={buttonVariants()}>
              Sign in
            </Link>
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Back to Registry
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  if (session.user.role !== "admin") {
    return (
      <main className="mx-auto max-w-2xl px-4 py-16 sm:px-6 lg:px-8">
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle className="text-destructive flex items-center gap-2">
              <ShieldAlert className="size-4" />
              Admin privileges required
            </CardTitle>
            <CardDescription>
              Your account ({session.user.email}) does not have global Admin
              permissions. Only global Admins can govern tags, inspect the
              site-wide audit log, or revoke other users&apos; personal access
              tokens.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Back to Registry
            </Link>
            <Link
              href="/settings/tokens"
              className={buttonVariants({ variant: "ghost" })}
            >
              Manage Your PATs
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="bg-background text-foreground min-h-screen">
      <AdminGovernancePanel />
    </main>
  );
}
