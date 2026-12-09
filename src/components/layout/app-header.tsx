"use client";

import { useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import { BookOpen, KeyRound, LogIn, LogOut, Plus, Shield } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";

import { Button, buttonVariants } from "~/components/ui/button";
import { authClient } from "~/server/better-auth/client";
import { StatusBadge } from "./status-badge";

export interface HeaderUser {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly role: "user" | "admin";
}

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly icon: React.ComponentType<{ className?: string }>;
  readonly matches: (pathname: string) => boolean;
}

const BASE_NAV_ITEMS: readonly NavItem[] = [
  {
    href: "/",
    label: "Catalog",
    icon: BookOpen,
    matches: (pathname) =>
      pathname === "/" ||
      (pathname.startsWith("/skills/") && pathname !== "/skills/new"),
  },
  {
    href: "/skills/new",
    label: "New Skill",
    icon: Plus,
    matches: (pathname) => pathname === "/skills/new",
  },
  {
    href: "/settings/tokens",
    label: "API Tokens",
    icon: KeyRound,
    matches: (pathname) => pathname.startsWith("/settings/tokens"),
  },
];

const ADMIN_NAV_ITEM: NavItem = {
  href: "/admin",
  label: "Admin",
  icon: Shield,
  matches: (pathname) => pathname.startsWith("/admin"),
};

export function AppHeader({
  initialUser,
}: {
  readonly initialUser: HeaderUser | null;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { data: liveSession, isPending } = authClient.useSession();
  const [isSigningOut, setIsSigningOut] = useState(false);

  const liveUser = liveSession?.user
    ? {
        id: liveSession.user.id,
        name: liveSession.user.name,
        email: liveSession.user.email,
        role:
          (liveSession.user as { role?: unknown }).role === "admin"
            ? ("admin" as const)
            : initialUser?.id === liveSession.user.id
              ? initialUser.role
              : ("user" as const),
      }
    : null;

  const currentUser = isPending ? initialUser : liveUser;

  const navItems =
    currentUser?.role === "admin"
      ? [...BASE_NAV_ITEMS, ADMIN_NAV_ITEM]
      : BASE_NAV_ITEMS;

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await authClient.signOut();
      queryClient.clear();
      router.push("/");
      router.refresh();
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <header className="border-border bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-0 z-30 border-b backdrop-blur">
      <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-6">
          <Link
            href="/"
            className="text-foreground flex shrink-0 items-center gap-2.5 transition-opacity hover:opacity-85"
          >
            <Image
              src="/logo.svg"
              alt="Skillbox"
              width={26}
              height={26}
              className="rounded-md"
              priority
            />
            <span className="text-sm font-semibold tracking-tight">
              Skillbox
            </span>
          </Link>

          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1 overflow-x-auto"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = item.matches(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium whitespace-nowrap transition-colors",
                    active
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          {currentUser ? (
            <>
              <div className="hidden items-center gap-2 sm:flex">
                <span
                  className="text-muted-foreground max-w-[200px] truncate font-mono text-xs"
                  title={currentUser.email}
                >
                  {currentUser.email}
                </span>
                <StatusBadge
                  tone={currentUser.role === "admin" ? "admin" : "neutral"}
                  mono
                >
                  {currentUser.role}
                </StatusBadge>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSignOut}
                disabled={isSigningOut}
              >
                <LogOut className="size-3.5" />
                <span>{isSigningOut ? "Signing out..." : "Sign out"}</span>
              </Button>
            </>
          ) : (
            <Link
              href="/sign-in"
              className={buttonVariants({ variant: "default", size: "sm" })}
            >
              <LogIn className="size-3.5" />
              <span>Sign in</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
