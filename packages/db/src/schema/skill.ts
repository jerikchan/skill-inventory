import { pgEnum, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { skillStatuses } from "./skill-status";

export const skillStatus = pgEnum("skill_status", skillStatuses);

export const skill = pgTable("skill", {
  id: uuid("id").primaryKey().defaultRandom(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  content: text("content").notNull(),
  status: skillStatus("status").notNull().default("draft"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type SkillStatus = (typeof skillStatuses)[number];
export type Skill = typeof skill.$inferSelect;
export type SkillSummary = Omit<Skill, "content">;
export type PublishedSkill = Pick<
  Skill,
  "slug" | "name" | "description" | "content" | "updatedAt"
>;
export type PublishedSummary = Omit<PublishedSkill, "content">;
