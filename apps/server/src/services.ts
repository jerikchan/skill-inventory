import { createAuth } from "@skill-inventory/auth";
import { createDb } from "@skill-inventory/db";

import { ENV } from "./env.server";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db);
