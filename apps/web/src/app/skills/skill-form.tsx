"use client";

import {
  contentSchema,
  createSkillInput,
  descriptionSchema,
  nameSchema,
  skillFieldsSchema,
  slugSchema,
} from "@skill-inventory/api/skill/schema";
import type { SkillStatus } from "@skill-inventory/db/schema/skill";
import { Button } from "@skill-inventory/ui/components/button";
import { Input } from "@skill-inventory/ui/components/input";
import { Label } from "@skill-inventory/ui/components/label";
import { Textarea } from "@skill-inventory/ui/components/textarea";
import { useForm } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { TRPCClientError } from "@trpc/client";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

import { useTRPC } from "@/utils/trpc";

interface SkillFormValues {
  content: string;
  description: string;
  name: string;
  slug: string;
}

type SkillFormProps =
  | { mode: "create" }
  | {
      mode: "edit";
      onDirtyChange: (dirty: boolean) => void;
      skill: SkillFormValues & { id: string; status: SkillStatus };
    };

const editFormSchema = skillFieldsSchema.extend({ slug: z.string() });

const errorMessage = (error: unknown) => {
  if (error instanceof TRPCClientError) {
    return error.message;
  }
  return "请求失败";
};

const isConflict = (error: unknown) =>
  error instanceof TRPCClientError && error.data?.code === "CONFLICT";

const submitState = (state: {
  canSubmit: boolean;
  isDirty: boolean;
  isSubmitting: boolean;
}) => ({
  dirty: state.isDirty,
  submitting: state.isSubmitting,
  valid: state.canSubmit,
});

export const SkillForm = (props: SkillFormProps) => {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [slugConflict, setSlugConflict] = useState(false);

  const invalidateSkills = async () => {
    await queryClient.invalidateQueries(trpc.skill.pathFilter());
  };

  const createSkill = useMutation(
    trpc.skill.create.mutationOptions({
      onSuccess: async (skill) => {
        await invalidateSkills();
        router.push(`/skills/${skill.id}` as Route);
      },
      onError: (error) => {
        if (isConflict(error)) {
          setSlugConflict(true);
          return;
        }
        toast.error(errorMessage(error));
      },
    })
  );

  const updateSkill = useMutation(
    trpc.skill.update.mutationOptions({
      onSuccess: async () => {
        await invalidateSkills();
        form.reset();
      },
      onError: (error) => {
        toast.error(errorMessage(error));
      },
    })
  );

  const form = useForm({
    defaultValues:
      props.mode === "edit"
        ? {
            slug: props.skill.slug,
            name: props.skill.name,
            description: props.skill.description,
            content: props.skill.content,
          }
        : {
            slug: "",
            name: "",
            description: "",
            content: "",
          },
    onSubmit: ({ value }) => {
      setSlugConflict(false);
      if (props.mode === "create") {
        const parsed = createSkillInput.safeParse(value);
        if (!parsed.success) {
          return;
        }
        createSkill.mutate(parsed.data);
        return;
      }
      const parsed = editFormSchema.safeParse(value);
      if (!parsed.success) {
        return;
      }
      updateSkill.mutate({ id: props.skill.id, ...parsed.data });
    },
    validators: {
      onSubmit: props.mode === "create" ? createSkillInput : editFormSchema,
    },
  });

  const reportDirty = props.mode === "edit" ? props.onDirtyChange : undefined;

  useEffect(() => {
    reportDirty?.(form.state.isDirty);
    return form.store.subscribe(() => {
      reportDirty?.(form.state.isDirty);
    }).unsubscribe;
  }, [form.store, reportDirty]);

  const submitForm = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    event.stopPropagation();
    form.handleSubmit();
  };

  const changeSlug = (value: string) => {
    setSlugConflict(false);
    return value;
  };

  return (
    <form className="space-y-4" onSubmit={submitForm}>
      <form.Field name="slug" validators={{ onSubmit: slugSchema }}>
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor={field.name}>slug</Label>
            <Input
              id={field.name}
              name={field.name}
              onBlur={field.handleBlur}
              onChange={(event) => {
                field.handleChange(changeSlug(event.target.value));
              }}
              readOnly={props.mode === "edit"}
              value={field.state.value}
            />
            {field.state.meta.errors.map((error) => (
              <p className="text-red-500" key={error?.message}>
                {error?.message}
              </p>
            ))}
            {slugConflict ? <p className="text-red-500">slug 已存在</p> : null}
          </div>
        )}
      </form.Field>

      <form.Field name="name" validators={{ onSubmit: nameSchema }}>
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor={field.name}>名称</Label>
            <Input
              id={field.name}
              name={field.name}
              onBlur={field.handleBlur}
              onChange={(event) => field.handleChange(event.target.value)}
              value={field.state.value}
            />
            {field.state.meta.errors.map((error) => (
              <p className="text-red-500" key={error?.message}>
                {error?.message}
              </p>
            ))}
          </div>
        )}
      </form.Field>

      <form.Field
        name="description"
        validators={{ onSubmit: descriptionSchema }}
      >
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor={field.name}>描述</Label>
            <Textarea
              id={field.name}
              name={field.name}
              onBlur={field.handleBlur}
              onChange={(event) => field.handleChange(event.target.value)}
              value={field.state.value}
            />
            {field.state.meta.errors.map((error) => (
              <p className="text-red-500" key={error?.message}>
                {error?.message}
              </p>
            ))}
          </div>
        )}
      </form.Field>

      <form.Field name="content" validators={{ onSubmit: contentSchema }}>
        {(field) => (
          <div className="space-y-2">
            <Label htmlFor={field.name}>正文</Label>
            <Textarea
              id={field.name}
              name={field.name}
              onBlur={field.handleBlur}
              onChange={(event) => field.handleChange(event.target.value)}
              value={field.state.value}
            />
            {field.state.meta.errors.map((error) => (
              <p className="text-red-500" key={error?.message}>
                {error?.message}
              </p>
            ))}
          </div>
        )}
      </form.Field>

      <form.Subscribe selector={submitState}>
        {({ dirty, submitting, valid }) => (
          <Button disabled={!(dirty && valid) || submitting} type="submit">
            {submitting ? "保存中..." : "保存"}
          </Button>
        )}
      </form.Subscribe>
    </form>
  );
};
