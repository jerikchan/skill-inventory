import { unstable_rethrow } from "next/navigation";

import { AuthRequiredState } from "~/components/layout/auth-required-state";
import { SkillCatalog } from "~/components/skills/catalog/skill-catalog";
import { env } from "~/env";
import { getSession } from "~/server/better-auth/server";
import { api, HydrateClient } from "~/trpc/server";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    tag?: string;
    owner?: string;
    archived?: string;
  }>;
}) {
  const params = await searchParams;
  const initialQuery = params.q?.trim() ?? "";
  const initialTag = params.tag?.trim().toLowerCase() ?? null;
  const initialOwner = params.owner?.trim() ?? "";
  const initialIncludeArchived = params.archived === "true";

  const session = await getSession();
  const isAuthenticated = Boolean(session?.user);
  const canRead = isAuthenticated || env.ALLOW_ANONYMOUS_READ;

  if (!canRead) {
    return <AuthRequiredState nextPath="/" />;
  }

  try {
    await Promise.all([
      api.skill.list.prefetch({
        q: initialQuery || undefined,
        tag: initialTag ?? undefined,
        owner: initialOwner || undefined,
        includeArchived: initialIncludeArchived,
        page: 1,
        limit: 12,
      }),
      api.tag.listAll.prefetch({ limit: 50 }),
    ]);
  } catch (error) {
    unstable_rethrow(error);
  }

  return (
    <HydrateClient>
      <SkillCatalog
        isAuthenticated={isAuthenticated}
        initialQuery={initialQuery}
        initialTag={initialTag}
        initialOwner={initialOwner}
        initialIncludeArchived={initialIncludeArchived}
      />
    </HydrateClient>
  );
}
