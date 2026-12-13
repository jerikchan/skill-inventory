import { requireSession } from "@/lib/require-session";

import { SkillList } from "./skill-list";

export default async function SkillsPage() {
  await requireSession();

  return (
    <main className="container mx-auto max-w-4xl px-4 py-6">
      <SkillList />
    </main>
  );
}
