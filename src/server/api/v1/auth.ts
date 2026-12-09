import type { MiddlewareHandler } from "hono";

import { verifyPat } from "~/server/skills/services";
import { jsonError } from "./errors";
import type { V1AppDeps, V1Env } from "./types";

const BEARER_HEADER_RE = /^Bearer\s+(\S+)$/i;
const AUTH_CHALLENGE_HEADER = { "WWW-Authenticate": 'Bearer realm="skillbox"' };

export function createReadAuthMiddleware(
  deps: V1AppDeps,
): MiddlewareHandler<V1Env> {
  const now = deps.now ?? (() => new Date());

  return async (c, next) => {
    const authHeader = c.req.header("authorization");

    if (authHeader !== undefined && authHeader.trim().length > 0) {
      const match = BEARER_HEADER_RE.exec(authHeader.trim());
      if (!match?.[1]) {
        return jsonError(
          401,
          "UNAUTHORIZED",
          "Invalid Authorization header format; expected Bearer token",
          AUTH_CHALLENGE_HEADER,
        );
      }

      const verified = await verifyPat(deps.db, match[1], now());
      if (!verified) {
        return jsonError(
          401,
          "UNAUTHORIZED",
          "Invalid, expired, or revoked personal access token",
          AUTH_CHALLENGE_HEADER,
        );
      }

      c.set("principal", {
        kind: "pat",
        tokenId: verified.tokenId,
        userId: verified.userId,
      });
      await next();
      return;
    }

    const session = await deps.getSession(c.req.raw.headers);
    if (session?.user.id) {
      c.set("principal", {
        kind: "user",
        userId: session.user.id,
        role: session.user.role === "admin" ? "admin" : "user",
      });
      await next();
      return;
    }

    if (deps.allowAnonymousRead) {
      c.set("principal", { kind: "anonymous" });
      await next();
      return;
    }

    return jsonError(
      401,
      "UNAUTHORIZED",
      "Authentication required: provide a valid Bearer PAT or session cookie",
      AUTH_CHALLENGE_HEADER,
    );
  };
}
