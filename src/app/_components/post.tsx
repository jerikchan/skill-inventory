"use client";

import { useState } from "react";

import { api } from "~/trpc/react";
import { Button } from "~/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export function LatestPost() {
  const [latestPost] = api.post.getLatest.useSuspenseQuery();

  const utils = api.useUtils();
  const [name, setName] = useState("");
  const createPost = api.post.create.useMutation({
    onSuccess: async () => {
      await utils.post.invalidate();
      setName("");
    },
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your skill notes</CardTitle>
        <CardDescription>
          {latestPost
            ? `Most recent note: ${latestPost.name}`
            : "Capture a skill or idea to get started."}
        </CardDescription>
      </CardHeader>
      <CardContent>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          createPost.mutate({ name });
        }}
        className="flex flex-col gap-4"
      >
        <Field>
          <FieldLabel htmlFor="skill-note">New note</FieldLabel>
          <Input
            id="skill-note"
            type="text"
            placeholder="e.g. TypeScript generics"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Button type="submit" disabled={createPost.isPending || !name.trim()}>
          {createPost.isPending ? "Saving..." : "Add note"}
        </Button>
      </form>
      </CardContent>
    </Card>
  );
}
