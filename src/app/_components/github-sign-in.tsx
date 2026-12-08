"use client";

import { authClient } from "~/server/better-auth/client";
import { Button } from "~/components/ui/button";

export function GitHubSignIn() {
  return (
    <Button
      className="w-full"
      onClick={() =>
        authClient.signIn.social({
          provider: "github",
          callbackURL: "/",
        })
      }
      type="button"
    >
      Sign in with Github
    </Button>
  );
}
