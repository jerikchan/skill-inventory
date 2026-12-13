"use client";

import type { SkillStatus } from "@skill-inventory/db/schema/skill";
import { Button } from "@skill-inventory/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { useState } from "react";

import { useTRPC } from "@/utils/trpc";

const statusPresentation = {
  draft: { actionLabel: "发布", label: "草稿", next: "published" },
  published: { actionLabel: "取消发布", label: "已发布", next: "draft" },
} as const satisfies Record<
  SkillStatus,
  { actionLabel: string; label: string; next: SkillStatus }
>;

const filters = [
  { label: "全部", value: "all" },
  { label: "草稿", value: "draft" },
  { label: "已发布", value: "published" },
] as const;

type Filter = (typeof filters)[number]["value"];

const formatUpdatedAt = (updatedAt: Date | string) =>
  new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(updatedAt));

export const SkillList = () => {
  const trpc = useTRPC();
  const skills = useQuery(trpc.skill.list.queryOptions());
  const [filter, setFilter] = useState<Filter>("all");

  const selectFilter = (value: Filter) => {
    setFilter(value);
  };

  const rows = (skills.data ?? []).filter((skill) => {
    if (filter === "all") {
      return true;
    }
    return skill.status === filter;
  });

  const ready = skills.isSuccess;
  const hasRows = rows.length > 0;

  let body: ReactNode = null;
  if (ready && hasRows) {
    body = (
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b">
            <th className="py-2 pr-4 font-medium">名称</th>
            <th className="py-2 pr-4 font-medium">slug</th>
            <th className="py-2 pr-4 font-medium">状态</th>
            <th className="py-2 font-medium">更新时间</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((skill) => (
            <tr className="border-b" key={skill.id}>
              <td className="py-2 pr-4">
                <Link href={`/skills/${skill.id}` as Route}>{skill.name}</Link>
              </td>
              <td className="py-2 pr-4">{skill.slug}</td>
              <td className="py-2 pr-4">
                {statusPresentation[skill.status].label}
              </td>
              <td className="py-2">{formatUpdatedAt(skill.updatedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  if (ready && !hasRows) {
    body = <p>没有 Skill</p>;
  }
  if (!ready) {
    body = <p>加载中</p>;
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Skills</h1>
        <Link href="/skills/new">新建</Link>
      </div>

      <div className="flex gap-2">
        {filters.map((item) => (
          <Button
            aria-pressed={filter === item.value}
            key={item.value}
            onClick={() => {
              selectFilter(item.value);
            }}
            type="button"
            variant={filter === item.value ? "default" : "outline"}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {body}
    </div>
  );
};
