"use client";

import { useRef, useState } from "react";
import { Check, ChevronDown, CircleDashed, FileUp, Folder as FolderIcon, Layers, LoaderCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PaintedIcon } from "@/components/vault/colors";
import { NameDialog, type NameRequest } from "@/components/vault/dialogs";
import { FormError, FormMessage, useWork } from "@/components/vault/form";
import { goTo } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { keepGroups, keepImport, readKeepFiles, sealedSize, type KeepChoice, type KeepExport, type KeepGroup } from "@/lib/vault/keep";
import { newId, sortedFolders, type Folder } from "@/lib/vault/model";
import { MAX_VAULT_BYTES } from "@/lib/vault/protocol";
import { NotAZipError } from "@/lib/vault/zip";

const count = (number: number, one: string, many = `${one}s`) => `${number.toLocaleString("en")} ${number === 1 ? one : many}`;

/** Brings in notes from Google Keep: choose the file, check the labels, import. */
export function KeepDialog({ onClose }: { onClose: () => void }) {
  const [found, setFound] = useState<{ file: KeepExport; groups: KeepGroup[] } | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85dvh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-lg">
        {found ? <CheckLabels {...found} onClose={onClose} /> : <ChooseFile onFound={setFound} />}
      </DialogContent>
    </Dialog>
  );
}

function ChooseFile({ onFound }: { onFound: (found: { file: KeepExport; groups: KeepGroup[] }) => void }) {
  const { data } = useVault();
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, run } = useWork();

  const onFiles = (files: File[]) =>
    run(async () => {
      if (files.length === 0) return;
      const file = await readKeepFiles(files, data).catch((reason) => {
        if (reason instanceof NotAZipError) throw new FormError("This file can't be read. Choose the .zip from Google Takeout.");
        throw reason;
      });
      if (file.notes.length === 0) {
        throw new FormError(
          file.known > 0 ? "All notes in this file are already here." : "There are no Keep notes in this file. Check that Keep was ticked in Google Takeout.",
        );
      }
      onFound({ file, groups: keepGroups(file.notes, data) });
    });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Import from Google Keep</DialogTitle>
        <DialogDescription>The file is read on this device. Your notes are locked before anything goes online.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 overflow-y-auto">
        <ol className="list-decimal space-y-2 pl-5 marker:text-muted-foreground">
          <li>
            Open{" "}
            <a href="https://takeout.google.com" target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-4">
              Google Takeout
            </a>
            , press &ldquo;Deselect all&rdquo;, then tick only Keep.
          </li>
          <li>Create the export as a .zip and download it when Google emails you.</li>
          <li>Choose the .zip here. You don&apos;t need to open it first.</li>
        </ol>
        <FormMessage error={error} />
        <input
          ref={input}
          type="file"
          multiple
          accept=".zip,.json,application/zip,application/json"
          aria-label="File from Google Takeout"
          className="hidden"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // So the same file can be chosen again.
            event.target.value = "";
            void onFiles(files);
          }}
        />
        <Button size="lg" className="h-10" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <LoaderCircle className="animate-spin" /> : <FileUp />}
          {busy ? "Reading your notes" : "Choose file"}
        </Button>
      </div>
    </>
  );
}

function CheckLabels({ file, groups, onClose }: { file: KeepExport; groups: KeepGroup[]; onClose: () => void }) {
  const { data, commit } = useVault();
  const [choices, setChoices] = useState(() => new Map<string | null, KeepChoice>(groups.map(({ label }) => [label, { on: true, folderId: null }])));
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const [error, setError] = useState<string | null>(null);
  const folders = sortedFolders(data);
  const allOn = groups.every(({ label }) => choices.get(label)?.on);
  const total = keepImport(file.notes, groups, choices).notes;

  const choose = (labels: (string | null)[], part: Partial<KeepChoice>) => {
    setError(null);
    setChoices((current) => new Map([...current].map(([label, choice]) => [label, labels.includes(label) ? { ...choice, ...part } : choice])));
  };
  const addFolder = (label: string) =>
    setNaming({
      title: "New folder",
      placeholder: "Links",
      action: "Create",
      onSave: (name, color) => {
        const folder: Folder = { type: "folder", id: newId(), name, color, hidden: false, createdAt: Date.now() };
        commit({ save: [folder] });
        choose([label], { folderId: folder.id });
      },
    });

  const onImport = () => {
    const change = keepImport(file.notes, groups, choices);
    const size = [...data.folders, ...data.categories, ...data.notes, ...change.save].reduce((sum, item) => sum + sealedSize(item), 0);
    if (size > MAX_VAULT_BYTES) return setError("These notes need more space than your account has. Untick some labels.");
    commit({ save: change.save });
    onClose();
    goTo({ name: "all" });
    toast.success(`${count(change.notes, "note")} imported`, {
      duration: 10_000,
      action: { label: "Undo", onClick: () => commit({ remove: change.save.map((item) => item.id) }) },
    });
  };

  const remarks = [
    file.withPictures > 0 && `Pictures and recordings stay in Keep (${count(file.withPictures, "note")}).`,
    file.onlyPicture > 0 && `${count(file.onlyPicture, "note")} with only a picture left out.`,
    file.trashed > 0 && `${count(file.trashed, "note")} in Keep's trash left out.`,
    file.known > 0 && `${count(file.known, "note")} already here left out.`,
    file.tooLong > 0 && `${count(file.tooLong, "note")} too long to import.`,
    file.notes.some(({ labels }) => labels.length > 1) && "A note with several labels goes to the first one that's ticked.",
  ].filter(Boolean);

  return (
    <>
      <DialogHeader>
        <DialogTitle>Check your labels</DialogTitle>
        <DialogDescription>Each label becomes a category. Untick what you don&apos;t want, and pick a folder if you like.</DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-col gap-4">
        {groups.length > 1 && (
          <label className="flex items-center gap-3 border-b pb-3 pl-0.5 font-medium">
            <Checkbox checked={allOn} onCheckedChange={(on) => choose(groups.map(({ label }) => label), { on })} />
            All
          </label>
        )}
        <ul className="-my-1 min-h-0 overflow-y-auto py-1">
          {groups.map(({ label, count: number, category }) => {
            const choice = choices.get(label)!;
            const folder = data.folders.find((item) => item.id === (category ? category.folderId : choice.folderId));
            return (
              <li key={label ?? ""} className="flex min-h-10 items-center gap-2">
                <label className="flex min-w-0 flex-1 items-center gap-3 py-2 pl-0.5">
                  <Checkbox checked={choice.on} onCheckedChange={(on) => choose([label], { on })} />
                  <PaintedIcon icon={label === null ? CircleDashed : Layers} color={category?.color} className="size-4 shrink-0" />
                  <span className="truncate">{label ?? "No label"}</span>
                  <span className="text-muted-foreground">{number.toLocaleString("en")}</span>
                </label>
                {label !== null && category && (
                  <span className="max-w-[45%] truncate px-2 text-xs text-muted-foreground">{folder ? `Already in ${folder.name}` : "Already here"}</span>
                )}
                {label !== null && !category && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      disabled={!choice.on}
                      render={<Button variant="ghost" size="sm" aria-label={`Folder for ${label}`} className="max-w-[45%] min-w-0 shrink font-normal text-muted-foreground" />}
                    >
                      {folder && <PaintedIcon icon={FolderIcon} color={folder.color} className="size-3.5!" />}
                      <span className="truncate">{folder?.name ?? "No folder"}</span>
                      <ChevronDown className="size-3!" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="max-w-56 min-w-40">
                      <DropdownMenuItem onClick={() => choose([label], { folderId: null })} className="gap-2 py-1.5">
                        <CircleDashed className="text-muted-foreground" /> No folder
                        {!folder && <Check className="ml-auto" />}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      {folders.map((item) => (
                        <DropdownMenuItem key={item.id} onClick={() => choose([label], { folderId: item.id })} className="gap-2 py-1.5">
                          <PaintedIcon icon={FolderIcon} color={item.color} />
                          <span className="truncate">{item.name}</span>
                          {item.id === folder?.id && <Check className="ml-auto" />}
                        </DropdownMenuItem>
                      ))}
                      {folders.length > 0 && <DropdownMenuSeparator />}
                      <DropdownMenuItem onClick={() => addFolder(label)} className="gap-2 py-1.5">
                        <Plus className="text-muted-foreground" /> New folder
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </li>
            );
          })}
        </ul>
        {remarks.length > 0 && <p className="border-t pt-3 text-xs text-pretty text-muted-foreground">{remarks.join(" ")}</p>}
        <FormMessage error={error} />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onImport} disabled={total === 0}>
            {total > 0 ? `Import ${count(total, "note")}` : "Nothing ticked"}
          </Button>
        </DialogFooter>
      </div>
      {naming && <NameDialog request={naming} onClose={() => setNaming(null)} />}
    </>
  );
}
