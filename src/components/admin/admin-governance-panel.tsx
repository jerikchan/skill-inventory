"use client";

import { ScrollText, Shield, ShieldOff, Tag } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { AdminPatRevocationSection } from "./admin-pat-revocation-section";
import { AuditLogSection } from "./audit-log-section";
import { GlobalTagsSection } from "./global-tags-section";

type AdminTab = "tags" | "audit" | "pat";

const TABS: readonly {
  readonly id: AdminTab;
  readonly label: string;
  readonly icon: typeof Tag;
}[] = [
  { id: "tags", label: "Global Tags", icon: Tag },
  { id: "audit", label: "Audit Log", icon: ScrollText },
  { id: "pat", label: "PAT Revocation", icon: ShieldOff },
];

export function AdminGovernancePanel() {
  const [activeTab, setActiveTab] = useState<AdminTab>("tags");

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="border-border space-y-1.5 border-b pb-5">
        <nav
          aria-label="Breadcrumb"
          className="text-muted-foreground flex items-center gap-1.5 text-xs"
        >
          <Link href="/" className="hover:text-foreground">
            Registry
          </Link>
          <span>/</span>
          <span className="text-foreground font-medium">Admin Governance</span>
        </nav>

        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-foreground text-xl font-semibold tracking-tight">
            Admin Governance Panel
          </h1>
          <span className="border-border bg-muted/60 text-muted-foreground inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium">
            <Shield className="size-3" />
            Global Admin
          </span>
        </div>
        <p className="text-muted-foreground text-sm">
          Manage organization-wide tags, inspect the append-only audit log, and
          revoke user personal access tokens.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Admin governance sections"
        className="border-border bg-muted/40 inline-flex flex-wrap gap-1 rounded-lg border p-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                isActive
                  ? "bg-background text-foreground ring-border shadow-xs ring-1"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <section role="tabpanel">
        {activeTab === "tags" ? (
          <GlobalTagsSection />
        ) : activeTab === "audit" ? (
          <AuditLogSection />
        ) : (
          <AdminPatRevocationSection />
        )}
      </section>
    </div>
  );
}
