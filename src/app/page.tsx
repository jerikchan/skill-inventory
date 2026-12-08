import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { GitHubSignIn } from "~/app/_components/github-sign-in";
import { LatestPost } from "~/app/_components/post";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { auth } from "~/server/better-auth";
import { getSession } from "~/server/better-auth/server";
import { api, HydrateClient } from "~/trpc/server";

export default async function Home() {
  const hello = await api.post.hello({ text: "from tRPC" });
  const session = await getSession();

  if (session) {
    void api.post.getLatest.prefetch();
  }

  return (
    <HydrateClient>
      <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-muted/40 px-4 py-12 sm:px-6">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-primary/10 via-transparent to-transparent" />
        <div className="relative z-10 flex w-full max-w-md flex-col gap-6">
          <header className="space-y-2 text-center">
            <p className="text-sm font-medium tracking-[0.2em] text-muted-foreground uppercase">
              Skill Inventory
            </p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
              Keep your skills in view.
            </h1>
            <p className="text-sm text-muted-foreground">
              A simple space to collect what you know and what you are learning.
            </p>
          </header>

          <Card className="shadow-lg shadow-black/5">
            <CardHeader className="text-center">
              <CardTitle className="text-xl">
                {session ? `Welcome, ${session.user.name}` : "Welcome back"}
              </CardTitle>
              <CardDescription>
                {session
                  ? "Your workspace is ready. Pick up where you left off."
                  : "Sign in to open your personal skill inventory."}
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5">
              {!session ? (
                <GitHubSignIn />
              ) : (
                <>
                  <p className="text-center text-sm text-muted-foreground">
                    {hello?.greeting}
                  </p>
                  <form>
                    <Button
                      className="w-full"
                      formAction={async () => {
                        "use server";
                        await auth.api.signOut({ headers: await headers() });
                        redirect("/");
                      }}
                      variant="outline"
                      type="submit"
                    >
                      Sign out
                    </Button>
                  </form>
                </>
              )}
            </CardContent>
          </Card>

          {session?.user && <LatestPost />}

          <footer className="text-center text-xs text-muted-foreground">
            Built for curious minds. One skill at a time.
          </footer>
        </div>
      </main>
    </HydrateClient>
  );
}
