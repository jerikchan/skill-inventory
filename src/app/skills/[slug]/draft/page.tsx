import { Lock } from "lucide-react";
import Link from "next/link";

import { DraftWorkbench } from "~/components/skills/draft/draft-workbench";
import { buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { getSession } from "~/server/better-auth/server";

export default async function SkillDraftPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const [{ slug }, session] = await Promise.all([params, getSession()]);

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
              You need an authenticated Skillbox session to open the draft
              workbench for{" "}
              <span className="text-foreground font-mono">{slug}</span>.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link href="/sign-in" className={buttonVariants()}>
              Sign in
            </Link>
            <Link
              href={`/skills/${encodeURIComponent(slug)}`}
              className={buttonVariants({ variant: "outline" })}
            >
              Back to Skill
            </Link>
          </CardContent>
        </Card>
      </main>
    );
  }

  return (
    <main className="bg-background text-foreground min-h-screen">
      <DraftWorkbench
        slug={slug}
        currentUser={{
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
          role: session.user.role === "admin" ? "admin" : "user",
        }}
      />
    </main>
  );
}
