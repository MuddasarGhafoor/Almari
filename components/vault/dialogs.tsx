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
import { PlaceColorPicker } from "@/components/vault/colors";
import { cleanName, MAX_NAME_LENGTH, type PlaceColor } from "@/lib/vault/model";

export type NameRequest = {
  title: string;
  placeholder: string;
  action: string;
  name?: string;
  color?: PlaceColor;
  onSave: (name: string, color: PlaceColor) => void;
  /** Adds a Delete button. Only for what can be undone. */
  onDelete?: () => void;
};
export type ConfirmRequest = { title: string; text: string; action: string; onConfirm: () => void };

/** Asks for the name and color of a folder or category. */
export function NameDialog({ request, onClose }: { request: NameRequest; onClose: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [color, setColor] = useState<PlaceColor>(request.color ?? "none");

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = cleanName(String(new FormData(event.currentTarget).get("name")));
    if (!name) return setError("Enter a name.");
    request.onSave(name, color);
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
          <div className="grid gap-2">
            <p className="text-sm font-medium">Color</p>
            <PlaceColorPicker value={color} onChange={setColor} />
          </div>
          <DialogFooter>
            {request.onDelete && (
              <Button
                type="button"
                variant="destructive"
                className="sm:mr-auto"
                onClick={() => {
                  request.onDelete?.();
                  onClose();
                }}
              >
                Delete
              </Button>
            )}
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

export type ColorRequest = { name: string; color: PlaceColor; onSave: (color: PlaceColor) => void };

/** Any color for a folder or category. */
export function ColorDialog({ request, onClose }: { request: ColorRequest; onClose: () => void }) {
  const [color, setColor] = useState(request.color);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Color of {request.name}</DialogTitle>
        </DialogHeader>
        <PlaceColorPicker startOpen value={color} onChange={setColor} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              request.onSave(color);
              onClose();
            }}
          >
            Save
          </Button>
        </DialogFooter>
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
