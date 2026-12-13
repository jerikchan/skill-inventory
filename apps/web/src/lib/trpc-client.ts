import type { AppRouter } from "@skill-inventory/api/routers/index";
import { createTRPCClient, httpBatchLink } from "@trpc/client";

function getServerUrl(url: string) {
  const processEnv = typeof process === "undefined" ? undefined : process.env;
  if (typeof window === "undefined" && processEnv?.SERVER_URL) {
    return processEnv.SERVER_URL.endsWith("/")
      ? processEnv.SERVER_URL.slice(0, -1)
      : processEnv.SERVER_URL;
  }

  return url.endsWith("/") ? url.slice(0, -1) : url;
}

const serverUrl = getServerUrl(process.env.NEXT_PUBLIC_SERVER_URL ?? "");

export function makeTRPCClient(headers?: HeadersInit) {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        fetch: (requestUrl, options) => {
          const merged = new Headers(options?.headers);
          if (headers) {
            new Headers(headers).forEach((value, key) => {
              merged.set(key, value);
            });
          }
          return fetch(requestUrl, {
            ...options,
            credentials: "include",
            headers: merged,
          });
        },
        url: `${serverUrl}/trpc`,
      }),
    ],
  });
}
