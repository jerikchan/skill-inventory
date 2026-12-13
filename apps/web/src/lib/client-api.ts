const trimTrailingSlash = (url: string) =>
  url.endsWith("/") ? url.slice(0, -1) : url;

export const getServerUrl = () => {
  const url =
    process.env.SERVER_URL ?? process.env.NEXT_PUBLIC_SERVER_URL ?? "";
  return trimTrailingSlash(url);
};

export const fetchClientToken = async (): Promise<string> => {
  const response = await fetch(`${getServerUrl()}/api/v1/client-token`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("读取客户端令牌失败");
  }

  const payload: unknown = await response.json();
  if (
    typeof payload !== "object" ||
    payload === null ||
    !("token" in payload) ||
    typeof payload.token !== "string"
  ) {
    throw new Error("读取客户端令牌失败");
  }

  return payload.token;
};
