import { createHash, timingSafeEqual } from "node:crypto";
import {
  getPublished,
  listPublished,
} from "@skill-inventory/api/skill/repository";
import { slugSchema } from "@skill-inventory/api/skill/schema";
import type { Database } from "@skill-inventory/db";
import { Hono } from "hono";

const hash = (value: string) => createHash("sha256").update(value).digest();

const notFound = { error: { code: "not_found", message: "Not found" } };

const unauthorized = {
  error: { code: "unauthorized", message: "Unauthorized" },
};

const internal = { error: { code: "internal", message: "Internal error" } };

const withIsoDate = <T extends { updatedAt: Date }>(row: T) => ({
  ...row,
  updatedAt: row.updatedAt.toISOString(),
});

const presentedToken = (header: string | undefined): string | undefined => {
  if (header === undefined) {
    return undefined;
  }
  const separator = header.indexOf(" ");
  if (separator === -1) {
    return undefined;
  }
  const scheme = header.slice(0, separator);
  if (scheme.toLowerCase() !== "bearer") {
    return undefined;
  }
  return header.slice(separator + 1);
};

export const createSkillsApi = ({
  db,
  token,
}: {
  db: Database;
  token: string;
}) => {
  const expected = hash(token);
  const app = new Hono();

  app.onError((_error, c) => {
    c.header("Cache-Control", "no-store");
    return c.json(internal, 500);
  });

  app.use("*", async (c, next) => {
    await next();
    c.header("Cache-Control", "no-store");
  });

  const authorized = (header: string | undefined) => {
    const presented = presentedToken(header);
    if (presented === undefined) {
      return false;
    }
    return timingSafeEqual(hash(presented), expected);
  };

  app.get("/", async (c) => {
    if (!authorized(c.req.header("authorization"))) {
      c.header("WWW-Authenticate", "Bearer");
      return c.json(unauthorized, 401);
    }
    const skills = await listPublished(db);
    return c.json({ skills: skills.map(withIsoDate) });
  });

  app.get("/:slug", async (c) => {
    if (!authorized(c.req.header("authorization"))) {
      c.header("WWW-Authenticate", "Bearer");
      return c.json(unauthorized, 401);
    }
    const parsed = slugSchema.safeParse(c.req.param("slug"));
    if (!parsed.success) {
      return c.json(notFound, 404);
    }
    const row = await getPublished(db, parsed.data);
    if (!row) {
      return c.json(notFound, 404);
    }
    return c.json(withIsoDate(row));
  });

  return app;
};

export const createClientTokenRoute = (token: string) => {
  const app = new Hono();

  // No bearer check: only the web app reaches this, server to server, after its own session check.
  app.get("/", (c) => {
    c.header("Cache-Control", "no-store");
    return c.json({ token });
  });

  return app;
};
