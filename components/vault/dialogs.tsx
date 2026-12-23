"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cleanName, MAX_NAME_LENGTH } from "@/lib/vault/model";

export type NameRequest = { title: string; placeholder: string; action: string; name?: string; onSave: (name: string) => void };
export type ConfirmRequest = { title: string; text: string; action: string; onConfirm: () => void };

/** Asks for a folder's or category's name. */
export function NameDialog({ request, onClose }: { request: NameRequest; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = cleanName(String(new FormData(event.currentTarget).get("name")));
    if (!name) return setError("Enter a name.");
    request.onSave(name);
    onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{request.title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={onSubmit} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="place-name">Name</Label>
            <Input
              id="place-name"
              name="name"
              className="h-10"
              defaultValue={request.name}
              placeholder={request.placeholder}
              maxLength={MAX_NAME_LENGTH}
              autoComplete="off"
              autoFocus
              aria-invalid={error !== null}
              onChange={() => setError(null)}
            />
            <p role="alert" className="text-sm text-destructive empty:hidden">
              {error}
            </p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">{request.action}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks before something that can't be undone. */
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose: () => void }) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{request.title}</AlertDialogTitle>
          <AlertDialogDescription>{request.text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              request.onConfirm();
              onClose();
            }}
          >
            {request.action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
