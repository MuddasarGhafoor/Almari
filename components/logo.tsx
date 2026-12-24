import Link from "next/link";
import { appName } from "@/lib/site";

/** A bulb with a keyhole: ideas only you can open. app/icon.svg is the same drawing. */
function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" className="size-8 shrink-0" aria-hidden>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path
        d="M16 4.5a8.5 8.5 0 0 0-4.5 15.7v.8a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-.8A8.5 8.5 0 0 0 16 4.5z"
        className="fill-primary-foreground"
      />
      <path d="M13.5 25.8h5" strokeWidth="2.2" strokeLinecap="round" className="stroke-primary-foreground" />
      <circle cx="16" cy="11.5" r="2.5" className="fill-primary" />
      <path d="M16 11.5V16" strokeWidth="2.2" strokeLinecap="round" className="stroke-primary" />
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
