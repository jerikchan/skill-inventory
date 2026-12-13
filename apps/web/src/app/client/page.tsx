import { requireSession } from "@/lib/require-session";

import { ClientConsole } from "./client-console";

export default async function ClientPage() {
  await requireSession();

  return (
    <main className="container mx-auto max-w-4xl px-4 py-6">
      <h1 className="mb-6 text-xl font-semibold">客户端</h1>
      <ClientConsole />
    </main>
  );
}
