"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/vault/dialogs";
import { FormMessage, PasswordField, readText, SubmitButton, useForm } from "@/components/vault/form";
import { useVault } from "@/components/vault/vault-provider";
import { unlockRecord, unlockVault } from "@/lib/vault/crypto";
import type { VaultItem } from "@/lib/vault/model";
import { deleteTestNotes, findTestNotes, type TestNotes } from "@/lib/vault/test-notes";

/** Offers to bring in notes from the first version, which were only in this browser. */
export function TestNotesBanner() {
  const { commit } = useVault();
  const [found, setFound] = useState<TestNotes | null>(null);
  const [open, setOpen] = useState<"bring" | "delete" | null>(null);

  useEffect(() => {
    findTestNotes().then(setFound, () => {});
  }, []);

  const { busy, error, onSubmit } = useForm(async (form) => {
    if (!found) return;
    const { key } = await unlockVault(found.lock, { password: readText(form, "password") });
    const items = await Promise.all(found.records.map((record) => unlockRecord<VaultItem>(key, record.id, record.sealed)));
    commit({ save: items });
    await deleteTestNotes();
    setFound(null);
    toast.success("Your test notes are in your account");
  });

  if (!found) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b bg-muted px-4 py-2 text-sm sm:px-6">
      <p className="min-w-0 flex-1 basis-52">This browser still has notes from the test version.</p>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => setOpen("delete")}>
          Delete them
        </Button>
        <Button onClick={() => setOpen("bring")}>Bring them in</Button>
      </div>
      {open === "bring" && (
        <Dialog open onOpenChange={(next) => !next && setOpen(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Bring in your test notes</DialogTitle>
              <DialogDescription>Enter the password you used for the test version.</DialogDescription>
            </DialogHeader>
            <form onSubmit={onSubmit} className="grid gap-4">
              <PasswordField autoFocus />
              <FormMessage error={error} />
              <SubmitButton busy={busy}>Bring them in</SubmitButton>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {open === "delete" && (
        <ConfirmDialog
          request={{
            title: "Delete the test notes?",
            text: "They are only in this browser. This can't be undone.",
            action: "Delete",
            onConfirm: () => void deleteTestNotes().then(() => setFound(null)),
          }}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
