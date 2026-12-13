import { slugSchema } from "@skill-inventory/api/skill/schema";
import { NextResponse } from "next/server";

import { fetchClientToken, getServerUrl } from "@/lib/client-api";
import { requireSession } from "@/lib/require-session";

const badPath = { error: { code: "bad_path", message: "不支持的路径" } };

const allowedPath = (path: string | null) => {
  if (path === "/api/v1/skills") {
    return true;
  }
  if (path === null || !path.startsWith("/api/v1/skills/")) {
    return false;
  }
  const slug = path.slice("/api/v1/skills/".length);
  if (slug.includes("/")) {
    return false;
  }
  return slugSchema.safeParse(slug).success;
};

const noStore = { headers: { "Cache-Control": "no-store" } };

export const GET = async (request: Request) => {
  await requireSession();

  const path = new URL(request.url).searchParams.get("path");
  if (!allowedPath(path)) {
    return NextResponse.json(badPath, { status: 400, ...noStore });
  }

  try {
    const token = await fetchClientToken();
    const response = await fetch(`${getServerUrl()}${path}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}` },
    });
    const body: unknown = await response.json();
    return NextResponse.json({ status: response.status, body }, noStore);
  } catch (error) {
    const message = error instanceof Error ? error.message : "请求失败";
    return NextResponse.json(
      { error: { code: "upstream_failed", message } },
      { status: 502, ...noStore }
    );
  }
};
