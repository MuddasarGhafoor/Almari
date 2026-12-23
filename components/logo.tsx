import Link from "next/link";
import { appName } from "@/lib/site";

/** A small cupboard: two doors with handles. app/icon.svg is the same drawing. */
function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <g fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="stroke-primary-foreground">
        <rect x="8" y="6" width="16" height="18" rx="2" />
        <path d="M16 6v18M11 24v2.5M21 24v2.5M13.4 14v2.5M18.6 14v2.5" />
      </g>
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
