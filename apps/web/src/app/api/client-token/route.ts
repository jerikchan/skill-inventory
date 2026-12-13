import { NextResponse } from "next/server";

import { fetchClientToken } from "@/lib/client-api";
import { requireSession } from "@/lib/require-session";

export const GET = async () => {
  await requireSession();

  try {
    const token = await fetchClientToken();
    return NextResponse.json(
      { token },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "读取客户端令牌失败";
    return NextResponse.json(
      { error: { code: "token_unavailable", message } },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
};
