import { eq } from "drizzle-orm";
import { db } from "~/server/db";
import { skills } from "~/server/db/schema";
import { isPublicSkill } from "~/server/skills/domain";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  const { slug } = await params;
  const skill = await db.query.skills.findFirst({
    where: eq(skills.slug, slug),
  });
  if (!skill || !isPublicSkill(skill))
    return Response.json({ error: "Skill not found" }, { status: 404 });
  return Response.json({
    name: skill.name,
    slug: skill.slug,
    description: skill.description,
    content: skill.content,
  });
}
