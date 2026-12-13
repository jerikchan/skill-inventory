"use client";

import { slugSchema } from "@skill-inventory/api/skill/schema";
import { Button } from "@skill-inventory/ui/components/button";
import { Input } from "@skill-inventory/ui/components/input";
import { Label } from "@skill-inventory/ui/components/label";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const serverUrl = (process.env.NEXT_PUBLIC_SERVER_URL ?? "").replace(
  /\/$/u,
  ""
);

const failureMessage = async (response: Response) => {
  const payload: unknown = await response.json().catch(() => null);
  if (
    typeof payload === "object" &&
    payload !== null &&
    "error" in payload &&
    typeof payload.error === "object" &&
    payload.error !== null &&
    "message" in payload.error &&
    typeof payload.error.message === "string"
  ) {
    return payload.error.message;
  }
  return "请求失败";
};

export const ClientConsole = () => {
  const [token, setToken] = useState("");
  const [slug, setSlug] = useState("");
  const [slugError, setSlugError] = useState<string | null>(null);
  const [result, setResult] = useState("");

  useEffect(() => {
    const loadToken = async () => {
      const response = await fetch("/api/client-token");
      if (!response.ok) {
        toast.error(await failureMessage(response));
        return;
      }
      const payload: unknown = await response.json();
      if (
        typeof payload === "object" &&
        payload !== null &&
        "token" in payload &&
        typeof payload.token === "string"
      ) {
        setToken(payload.token);
      }
    };

    loadToken().catch(() => {
      toast.error("请求失败");
    });
  }, []);

  const copyToken = () => {
    navigator.clipboard.writeText(token).then(
      () => {
        toast.success("已复制令牌");
      },
      () => {
        toast.error("复制失败");
      }
    );
  };

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        toast.success("已复制命令");
      },
      () => {
        toast.error("复制失败");
      }
    );
  };

  const run = async (path: string) => {
    const response = await fetch(
      `/api/client-test?path=${encodeURIComponent(path)}`
    );
    if (!response.ok) {
      toast.error(await failureMessage(response));
      return;
    }
    const payload: unknown = await response.json();
    setResult(JSON.stringify(payload, null, 2));
  };

  const runList = () => {
    run("/api/v1/skills").catch(() => {
      toast.error("请求失败");
    });
  };

  const runDetail = () => {
    const parsed = slugSchema.safeParse(slug);
    if (!parsed.success) {
      setSlugError(parsed.error.issues[0]?.message ?? "标识不合法");
      return;
    }
    setSlugError(null);
    run(`/api/v1/skills/${parsed.data}`).catch(() => {
      toast.error("请求失败");
    });
  };

  const onSlugChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSlug(event.target.value);
    setSlugError(null);
  };

  const listCurl = `curl -H "Authorization: Bearer ${token}" ${serverUrl}/api/v1/skills`;
  const detailCurl = `curl -H "Authorization: Bearer ${token}" ${serverUrl}/api/v1/skills/${slug}`;

  const copyListCurl = () => {
    copyText(listCurl);
  };

  const copyDetailCurl = () => {
    copyText(detailCurl);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Label htmlFor="client-token">客户端令牌</Label>
        <div className="flex gap-2">
          <Input id="client-token" readOnly value={token} />
          <Button onClick={copyToken} type="button">
            复制
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="slug">标识</Label>
        <Input id="slug" onChange={onSlugChange} value={slug} />
        {slugError === null ? null : (
          <p className="text-destructive text-sm">{slugError}</p>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <pre className="overflow-x-auto rounded border p-3 text-sm">
            {listCurl}
          </pre>
          <Button onClick={copyListCurl} type="button">
            复制
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <pre className="overflow-x-auto rounded border p-3 text-sm">
            {detailCurl}
          </pre>
          <Button onClick={copyDetailCurl} type="button">
            复制
          </Button>
        </div>
      </div>

      <div className="flex gap-2">
        <Button onClick={runList} type="button">
          获取列表
        </Button>
        <Button onClick={runDetail} type="button">
          读取
        </Button>
      </div>

      <pre className="overflow-x-auto rounded border p-3 text-sm">{result}</pre>
    </div>
  );
};
