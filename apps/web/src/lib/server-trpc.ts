import { QueryClient } from "@tanstack/react-query";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { headers } from "next/headers";

import { makeTRPCClient } from "@/lib/trpc-client";

export const getServerTrpc = async () => {
  const queryClient = new QueryClient();
  const trpc = createTRPCOptionsProxy({
    client: makeTRPCClient(await headers()),
    queryClient,
  });

  return { queryClient, trpc };
};
