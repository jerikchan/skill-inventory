import { Suspense } from "react";
import { type Metadata } from "next";
import { SkillDashboard } from "~/app/_components/skill-dashboard";

export const metadata: Metadata = {
  title: "Dashboard · Skill Inventory",
  description: "Publish, edit, and manage your team AI skills",
};

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-background">
          <p role="status" className="text-sm text-muted-foreground">
            Loading dashboard…
          </p>
        </div>
      }
    >
      <SkillDashboard />
    </Suspense>
  );
}
