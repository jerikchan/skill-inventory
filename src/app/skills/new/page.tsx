import { type Metadata } from "next";

import { AuthRequiredState } from "~/components/layout/auth-required-state";
import { getSession } from "~/server/better-auth/server";
import { NewSkillForm } from "./new-skill-form";

export const metadata: Metadata = {
  title: "New Skill",
};

export default async function NewSkillPage() {
  const session = await getSession();

  if (!session?.user) {
    return (
      <AuthRequiredState
        title="Sign in to create a Skill"
        description="You need an authenticated Skillbox account to register a new Skill."
        nextPath="/skills/new"
      />
    );
  }

  return <NewSkillForm />;
}
