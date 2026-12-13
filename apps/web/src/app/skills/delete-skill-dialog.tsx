"use client";

import { Button } from "@skill-inventory/ui/components/button";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import { useRouter } from "next/navigation";
import { useRef } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

const errorMessage = (error: unknown) => {
  if (error instanceof TRPCClientError) {
    return error.message;
  }
  return "请求失败";
};

export const DeleteSkillDialog = ({
  id,
  name,
}: {
  id: string;
  name: string;
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();

  const deleteSkill = useMutation(
    trpc.skill.delete.mutationOptions({
      onSuccess: () => {
        queryClient.removeQueries(trpc.skill.pathFilter());
      },
      onError: (error) => {
        dialogRef.current?.close();
        if (
          error instanceof TRPCClientError &&
          error.data?.code === "NOT_FOUND"
        ) {
          toast.error("Skill 不存在");
          router.push("/skills");
          return;
        }
        toast.error(errorMessage(error));
      },
    })
  );

  const openDialog = () => {
    dialogRef.current?.showModal();
  };

  const closeDialog = () => {
    dialogRef.current?.close();
  };

  const confirmDelete = () => {
    deleteSkill.mutate(
      { id },
      {
        onSuccess: () => {
          dialogRef.current?.close();
          router.push("/skills");
        },
      }
    );
  };

  return (
    <>
      <Button onClick={openDialog} type="button" variant="destructive">
        删除
      </Button>
      <dialog className="p-6" ref={dialogRef}>
        <p>删除 {name}？</p>
        <div className="mt-4 flex gap-2">
          <Button onClick={closeDialog} type="button" variant="outline">
            取消
          </Button>
          <Button
            disabled={deleteSkill.isPending}
            onClick={confirmDelete}
            type="button"
            variant="destructive"
          >
            删除
          </Button>
        </div>
      </dialog>
    </>
  );
};
