import Image from "next/image";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-foreground">
      <div className="flex max-w-md flex-col items-center gap-4 text-center">
        <Image
          src="/logo.svg"
          alt="Skillbox"
          width={56}
          height={56}
          className="rounded-xl"
          priority
        />
        <h1 className="text-2xl font-semibold tracking-tight">Skillbox</h1>
        <p className="text-sm text-muted-foreground">
          Self-hosted Agent Skill Registry for internal teams.
        </p>
      </div>
    </main>
  );
}
