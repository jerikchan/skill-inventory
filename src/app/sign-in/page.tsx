import { type Metadata } from "next";
import { unstable_rethrow } from "next/navigation";

import { sanitizeNextPath } from "~/components/layout/format";
import { env } from "~/env";
import { getSession } from "~/server/better-auth/server";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = {
  title: "Sign in",
};

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const params = await searchParams;
  const nextPath = sanitizeNextPath(params.next);
  const githubEnabled = Boolean(
    env.BETTER_AUTH_GITHUB_CLIENT_ID && env.BETTER_AUTH_GITHUB_CLIENT_SECRET,
  );

  let signedInEmail: string | null = null;
  try {
    const session = await getSession();
    signedInEmail = session?.user?.email ?? null;
  } catch (error) {
    unstable_rethrow(error);
  }

  return (
    <SignInForm
      githubEnabled={githubEnabled}
      nextPath={nextPath}
      signedInEmail={signedInEmail}
    />
  );
}
