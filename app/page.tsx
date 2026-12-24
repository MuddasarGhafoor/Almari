import Link from "next/link";
import { EntryScreen } from "@/components/entry-screen";
import { buttonVariants } from "@/components/ui/button";
import { appName, NEW_ACCOUNT } from "@/lib/site";
import { cn } from "@/lib/utils";

const button = "h-11 w-full px-6 sm:w-40";

/** A simple start page; the real home page comes later. */
export default function HomePage() {
  return (
    <EntryScreen card={false} className="max-w-2xl text-center">
      <p className="mb-3 font-medium text-muted-foreground">{appName}</p>
      <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">Notes that stay where you put them.</h1>
      <p className="mt-4 text-pretty text-muted-foreground sm:text-lg">Folders, categories and notes that only you can read.</p>
      <div className="mt-8 flex w-full max-w-xs flex-col gap-3 sm:max-w-none sm:flex-row sm:justify-center">
        <Link href={`/app${NEW_ACCOUNT}`} className={cn(buttonVariants({ size: "lg" }), button)}>
          Get started
        </Link>
        <Link href="/app" className={cn(buttonVariants({ variant: "outline", size: "lg" }), button)}>
          Sign in
        </Link>
      </div>
    </EntryScreen>
  );
}
