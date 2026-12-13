import { skillStatuses } from "@skill-inventory/db/schema/skill-status";
import { z } from "zod";

const hasNonWhitespace = (value: string) => value.trim().length > 0;

export const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u)
  .min(2)
  .max(64)
  .brand("Slug");

export type Slug = z.output<typeof slugSchema>;

export const nameSchema = z.string().trim().min(1).max(100);

export const descriptionSchema = z.string().trim().min(1).max(500);

export const contentSchema = z.string().max(50_000).refine(hasNonWhitespace);

export const idSchema = z.uuid();

export const skillFieldsSchema = z.object({
  name: nameSchema,
  description: descriptionSchema,
  content: contentSchema,
});

export const createSkillInput = skillFieldsSchema.extend({
  slug: slugSchema,
});

export const updateSkillInput = skillFieldsSchema.extend({
  id: idSchema,
});

export const setStatusInput = z.object({
  id: idSchema,
  status: z.enum(skillStatuses),
});
