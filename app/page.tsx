import Link from "next/link";
import { Logo } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { appDescription, appName } from "@/lib/site";

/** A simple start page; the real home page comes later. */
export default function HomePage() {
  return (
    <>
      <header className="flex h-16 items-center justify-between border-b px-4 sm:px-6">
        <Logo />
        <ThemeToggle />
      </header>
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-start justify-center gap-6 px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Notes that stay where you put them.</h1>
        <p className="text-lg text-pretty text-muted-foreground">{appDescription}</p>
        <Link href="/app" className={buttonVariants({ size: "lg", className: "h-11 px-5" })}>
          Open {appName}
        </Link>
      </main>
    </>
  );
}
