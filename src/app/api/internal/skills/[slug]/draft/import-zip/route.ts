import { handleImportDraftZip } from "~/server/api/routers/skill";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ slug: string }> },
): Promise<Response> {
  const { slug } = await context.params;
  return handleImportDraftZip(request, { slug });
}
