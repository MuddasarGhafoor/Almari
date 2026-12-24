import Link from "next/link";
import { appName } from "@/lib/site";
import { cn } from "@/lib/utils";

/** A note with a keyhole: only you can open it. app/icon.svg is the same drawing. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="2 2 28 28" fill="none" className={cn("size-8 shrink-0", className)} aria-hidden>
      <path d="M8.5 2.5H20l8 8V25a4.5 4.5 0 0 1-4.5 4.5h-15A4.5 4.5 0 0 1 4 25V7a4.5 4.5 0 0 1 4.5-4.5z" className="fill-brand" />
      <path d="M20 2.5l8 8h-5.5A2.5 2.5 0 0 1 20 8z" fill="#4d43ae" />
      <circle cx="16" cy="15.3" r="4.1" fill="#fff" />
      <path d="M16 15.3v7.3" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="inline-flex items-center gap-2.5 rounded-md text-base font-semibold tracking-tight">
      <LogoMark />
      {appName}
    </Link>
  );
}
