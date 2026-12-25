"use client";

import { useState } from "react";
import { Check, CircleDashed, Pencil, Plus, Tag } from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PaintedIcon } from "@/components/vault/colors";
import { NameDialog, type NameRequest } from "@/components/vault/dialogs";
import { LONG_UNDO } from "@/components/vault/task-parts";
import { useVault } from "@/components/vault/vault-provider";
import { newId } from "@/lib/vault/model";
import { deleteTaskCategory, sortedTaskCategories, type TaskCategory } from "@/lib/vault/tasks";

/** Tasks have their own categories, apart from the notes. They are made and changed here. */
export function TaskCategoryMenu({
  current,
  onPick,
  align = "start",
  trigger,
  children,
}: {
  current: string | null;
  onPick: (id: string | null) => void;
  align?: "start" | "end";
  /** The button; `children` is what it shows */
  trigger: React.ReactElement;
  children: React.ReactNode;
}) {
  const { data, commit } = useVault();
  const [naming, setNaming] = useState<NameRequest | null>(null);
  const categories = sortedTaskCategories(data);

  const add = () =>
    setNaming({
      title: "New task category",
      placeholder: "Home",
      action: "Create",
      onSave: (name, color) => {
        const category: TaskCategory = { type: "task-category", id: newId(), name, color, createdAt: Date.now() };
        commit({ save: [category] });
        onPick(category.id);
      },
    });

  const edit = (category: TaskCategory) =>
    setNaming({
      title: "Edit category",
      placeholder: "Home",
      action: "Save",
      name: category.name,
      color: category.color,
      onSave: (name, color) => commit({ save: [{ ...category, name, color }] }),
      onDelete: () => {
        const change = deleteTaskCategory(data, category.id);
        const tasks = data.tasks.filter((task) => task.categoryId === category.id);
        commit(change);
        toast(`${category.name} deleted. Its tasks are still here.`, {
          duration: LONG_UNDO,
          action: { label: "Undo", onClick: () => commit({ save: [category, ...tasks] }) },
        });
      },
    });

  const name = (category: TaskCategory) => (
    <>
      <PaintedIcon icon={Tag} color={category.color} />
      <span className="truncate">{category.name}</span>
    </>
  );

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={trigger}>{children}</DropdownMenuTrigger>
        <DropdownMenuContent align={align} className="w-48">
          <DropdownMenuItem onClick={() => onPick(null)} className="gap-2 py-1.5">
            <CircleDashed className="text-muted-foreground" /> No category
            {current === null && <Check className="ml-auto" />}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {categories.map((category) => (
            <DropdownMenuItem key={category.id} onClick={() => onPick(category.id)} className="gap-2 py-1.5">
              {name(category)}
              {category.id === current && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
          {categories.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem onClick={add} className="gap-2 py-1.5">
            <Plus className="text-muted-foreground" /> New category
          </DropdownMenuItem>
          {categories.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2 py-1.5">
                <Pencil className="text-muted-foreground" /> Edit category
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-w-56 min-w-40">
                {categories.map((category) => (
                  <DropdownMenuItem key={category.id} onClick={() => edit(category)} className="gap-2 py-1.5">
                    {name(category)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {naming && <NameDialog request={naming} onClose={() => setNaming(null)} />}
    </>
  );
}
