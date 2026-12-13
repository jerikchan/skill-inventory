import { TRPCClientError } from "@trpc/client";
import Link from "next/link";

import { requireSession } from "@/lib/require-session";
import { getServerTrpc } from "@/lib/server-trpc";

import { SkillEdit } from "../skill-edit";

export default async function SkillPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSession();
  const { id } = await params;
  const { queryClient, trpc } = await getServerTrpc();

  try {
    const skill = await queryClient.fetchQuery(
      trpc.skill.get.queryOptions({ id })
    );

    return (
      <main className="container mx-auto max-w-2xl px-4 py-6">
        <h1 className="mb-6 text-2xl font-bold">{skill.name}</h1>
        <SkillEdit skill={skill} />
      </main>
    );
  } catch (error) {
    if (error instanceof TRPCClientError && error.data?.code === "NOT_FOUND") {
      return (
        <main className="container mx-auto max-w-2xl px-4 py-6">
          <p>Skill 不存在</p>
          <Link href="/skills">返回列表</Link>
        </main>
      );
    }
    throw error;
  }
}
