import type { Session } from "@skill-inventory/auth";
import type { Database } from "@skill-inventory/db";

export type Context = {
  session: Session | null;
  db: Database;
};
