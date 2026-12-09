import { Lock } from "lucide-react";
import Link from "next/link";

import { PatSettingsClient } from "~/components/settings/pat-settings-client";
import { buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { getSession } from "~/server/better-auth/server";

export default async function PatSettingsPage() {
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
              Sign in to create and manage your personal access tokens.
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

  return (
    <main className="bg-background text-foreground min-h-screen">
      <PatSettingsClient />
    </main>
  );
}
