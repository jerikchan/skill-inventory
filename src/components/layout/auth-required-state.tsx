import { Lock } from "lucide-react";
import Link from "next/link";

import { buttonVariants } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";

export function AuthRequiredState({
  title = "Sign in to access Skillbox",
  description = "This internal Skill registry requires an authenticated session to browse or manage skills.",
  nextPath = "/",
}: {
  readonly title?: string;
  readonly description?: string;
  readonly nextPath?: string;
}) {
  const signInHref =
    nextPath && nextPath !== "/"
      ? `/sign-in?next=${encodeURIComponent(nextPath)}`
      : "/sign-in";

  return (
    <div className="mx-auto flex max-w-md flex-col items-center justify-center py-16">
      <Card className="w-full">
        <CardHeader className="text-center">
          <div className="border-border bg-muted/60 mx-auto mb-2 flex size-10 items-center justify-center rounded-lg border">
            <Lock className="text-muted-foreground size-4" />
          </div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <Link
            href={signInHref}
            className={buttonVariants({ variant: "default" })}
          >
            Sign in or create account
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
