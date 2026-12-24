import type { Metadata } from "next";
import { Geist } from "next/font/google";
import { Suspense } from "react";
import { NewPageAtTop } from "@/components/new-page-at-top";
import { ThemeWatcher } from "@/components/theme-watcher";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { appDescription, appFullName, appName } from "@/lib/site";
import { themeScript } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  applicationName: appName,
  title: { default: appFullName, template: `%s · ${appName}` },
  description: appDescription,
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script adds `.dark` before React loads, so the class differs from the server HTML.
    <html lang="en" suppressHydrationWarning className={`${geistSans.variable} h-full antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="min-h-full font-sans">
        <ThemeWatcher />
        <Suspense fallback={null}>
          <NewPageAtTop />
        </Suspense>
        {/* `isolate` keeps popups (menus, dialogs, tooltips) stacking above the page. */}
        <div className="isolate flex min-h-dvh flex-col">
          <TooltipProvider>{children}</TooltipProvider>
        </div>
        {/* On phones, messages sit above the bottom bar. */}
        <Toaster position="bottom-center" mobileOffset={{ bottom: "calc(6rem + env(safe-area-inset-bottom))" }} />
      </body>
    </html>
  );
}
