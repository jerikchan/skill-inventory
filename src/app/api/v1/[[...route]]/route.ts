import { env } from "~/env";
import { createV1App } from "~/server/api/v1";
import { auth } from "~/server/better-auth";
import { db } from "~/server/db";
import { createS3BlobStoreFromEnv } from "~/server/skills/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cachedApp: ReturnType<typeof createV1App> | undefined;

function getV1App(): ReturnType<typeof createV1App> {
  cachedApp ??= createV1App({
    db,
    blobStore: createS3BlobStoreFromEnv(),
    allowAnonymousRead: env.ALLOW_ANONYMOUS_READ,
    getSession: (headers) => auth.api.getSession({ headers }),
  });
  return cachedApp;
}

const handler = (request: Request): Promise<Response> | Response =>
  getV1App().fetch(request);

export { handler as GET, handler as HEAD, handler as OPTIONS };
