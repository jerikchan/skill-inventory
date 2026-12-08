import { z } from "zod";

export const skillInput = z.object({
  name: z.string().trim().min(1).max(120),
  slug: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().max(500).default(""),
  content: z.string().trim().min(1),
});

export const skillStatus = z.enum(["draft", "published"]);

export function isPublicSkill(skill: { status: string } | null | undefined) {
  return skill?.status === "published";
}
