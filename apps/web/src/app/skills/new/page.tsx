import { requireSession } from "@/lib/require-session";

import { SkillForm } from "../skill-form";

export default async function NewSkillPage() {
  await requireSession();

  return (
    <main className="container mx-auto max-w-2xl px-4 py-6">
      <h1 className="mb-6 text-2xl font-bold">新建 Skill</h1>
      <SkillForm mode="create" />
    </main>
  );
}
