import "~/styles/globals.css";

import { type Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { unstable_rethrow } from "next/navigation";

import { AppHeader, type HeaderUser } from "~/components/layout/app-header";
import { getSession } from "~/server/better-auth/server";
import { TRPCReactProvider } from "~/trpc/react";

export const metadata: Metadata = {
  title: {
    default: "Skillbox",
    template: "%s · Skillbox",
  },
  description: "Self-hosted Agent Skill Registry for internal teams",
  icons: [{ rel: "icon", url: "/logo.svg" }],
};

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

async function resolveInitialUser(): Promise<HeaderUser | null> {
  try {
    const session = await getSession();
    if (!session?.user) return null;
    return {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      role: session.user.role === "admin" ? "admin" : "user",
    };
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const initialUser = await resolveInitialUser();

  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="bg-background text-foreground min-h-screen font-sans">
        <TRPCReactProvider>
          <div className="flex min-h-screen flex-col">
            <AppHeader initialUser={initialUser} />
            <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
              {children}
            </main>
          </div>
        </TRPCReactProvider>
      </body>
    </html>
  );
}
