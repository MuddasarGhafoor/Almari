import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { LogoMark } from "@/components/logo";
import { ThemeToggle } from "@/components/theme-toggle";
import { buttonVariants } from "@/components/ui/button";
import { appName } from "@/lib/site";
import { cn } from "@/lib/utils";

/**
 * The screens before the notes: home, sign in, sign up, PIN and so on. Logo on top, everything in
 * the middle, purple main buttons. `data-entry` lets shared form parts fit in (`in-data-entry:`).
 */
export function EntryScreen({ card = true, className, children }: { card?: boolean; className?: string; children: React.ReactNode }) {
  return (
    <div
      data-entry
      className="relative flex flex-1 flex-col [--primary-foreground:#fff] [--primary:var(--brand)] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
    >
      <div className="absolute top-[calc(0.75rem+env(safe-area-inset-top))] right-3 sm:right-5">
        <ThemeToggle />
      </div>
      <main className={cn("m-auto flex w-full max-w-[26rem] flex-col items-center px-6 py-16 sm:px-0", className)}>
        <Link href="/" aria-label={`${appName} home page`} className="mb-5 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:mb-6">
          <LogoMark className="size-14" />
        </Link>
        {card ? <div className="w-full sm:rounded-2xl sm:border sm:bg-card sm:p-8">{children}</div> : children}
      </main>
    </div>
  );
}

/**
 * The arrow in the top left corner: one step back, or to the home page without `onClick`. Can be
 * used anywhere inside an EntryScreen; it places itself in the corner.
 */
export function BackButton({ onClick }: { onClick?: () => void }) {
  const props = {
    "aria-label": "Back",
    title: "Back",
    className: cn(
      buttonVariants({ variant: "ghost", size: "icon-lg" }),
      "absolute top-[calc(0.75rem+env(safe-area-inset-top))] left-3 not-in-data-entry:hidden sm:left-5",
    ),
  };
  return onClick ? (
    <button type="button" onClick={onClick} {...props}>
      <ArrowLeft />
    </button>
  ) : (
    <Link href="/" {...props}>
      <ArrowLeft />
    </Link>
  );
}
