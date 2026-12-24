import type { Metadata } from "next";
import { ShareWorker } from "@/components/vault/share-worker";
import { VaultGate } from "@/components/vault/vault-gate";
import { VaultProvider } from "@/components/vault/vault-provider";

export const metadata: Metadata = { title: "Your notes", robots: { index: false } };

/** The whole app runs in the browser: the server never sees a note. */
export default function AppPage() {
  return (
    <VaultProvider>
      <ShareWorker />
      <VaultGate />
    </VaultProvider>
  );
}
