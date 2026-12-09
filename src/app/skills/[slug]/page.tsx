import { TRPCError } from "@trpc/server";
import { type Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";

import { AuthRequiredState } from "~/components/layout/auth-required-state";
import {
  SkillDetailView,
  type CurrentUserSummary,
} from "~/components/skills/detail/skill-detail-view";
import { env } from "~/env";
import { getSession } from "~/server/better-auth/server";
import { api, HydrateClient } from "~/trpc/server";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: slug,
  };
}

export default async function SkillDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const session = await getSession();
  const canRead = Boolean(session?.user) || env.ALLOW_ANONYMOUS_READ;

  if (!canRead) {
    return <AuthRequiredState nextPath={`/skills/${slug}`} />;
  }

  let skillDetail: Awaited<ReturnType<typeof api.skill.getBySlug>> | null =
    null;

  try {
    skillDetail = await api.skill.getBySlug({ slug, includeDraft: true });
    const initialRef =
      skillDetail.channels.latest !== null
        ? "latest"
        : (skillDetail.versions[0]?.version ?? null);
    if (initialRef) {
      await api.skill.getVersionManifest.prefetch({ slug, ref: initialRef });
    }
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof TRPCError) {
      if (error.code === "NOT_FOUND" || error.code === "BAD_REQUEST") {
        notFound();
      }
      if (error.code === "UNAUTHORIZED") {
        return <AuthRequiredState nextPath={`/skills/${slug}`} />;
      }
    }
  }

  const currentUser: CurrentUserSummary | null = session?.user
    ? {
        id: session.user.id,
        email: session.user.email,
        role: session.user.role === "admin" ? "admin" : "user",
      }
    : null;

  return (
    <HydrateClient>
      <SkillDetailView
        slug={slug}
        currentUser={currentUser}
        initialSkill={skillDetail ?? undefined}
      />
    </HydrateClient>
  );
}
