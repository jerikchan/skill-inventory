"use client";

import type { SkillStatus } from "@skill-inventory/db/schema/skill";
import { Button } from "@skill-inventory/ui/components/button";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import { DeleteSkillDialog } from "./delete-skill-dialog";
import { SkillForm } from "./skill-form";

const statusPresentation = {
  draft: { label: "草稿", actionLabel: "发布", next: "published" },
  published: { label: "已发布", actionLabel: "取消发布", next: "draft" },
} as const satisfies Record<
  SkillStatus,
  { label: string; actionLabel: string; next: SkillStatus }
>;

const errorMessage = (error: unknown) => {
  if (error instanceof TRPCClientError) {
    return error.message;
  }
  return "请求失败";
};

export const SkillEdit = ({
  skill,
}: {
  skill: {
    id: string;
    slug: string;
    name: string;
    description: string;
    content: string;
    status: SkillStatus;
  };
}) => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const current = useQuery(trpc.skill.get.queryOptions({ id: skill.id }));
  const status = current.data?.status ?? skill.status;
  const presentation = statusPresentation[status];
  const [dirty, setDirty] = useState(false);

  const setStatus = useMutation(
    trpc.skill.setStatus.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries(trpc.skill.pathFilter());
      },
      onError: (error) => {
        toast.error(errorMessage(error));
      },
    })
  );

  const changeStatus = () => {
    setStatus.mutate({ id: skill.id, status: presentation.next });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <p>
          状态：<span>{presentation.label}</span>
        </p>
        <div className="flex gap-2">
          <Button
            disabled={dirty || setStatus.isPending}
            onClick={changeStatus}
            type="button"
          >
            {presentation.actionLabel}
          </Button>
          <DeleteSkillDialog id={skill.id} name={skill.name} />
        </div>
      </div>
      <SkillForm
        mode="edit"
        onDirtyChange={setDirty}
        skill={{ ...skill, status }}
      />
    </div>
  );
};
