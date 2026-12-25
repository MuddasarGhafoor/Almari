"use client";

import { ArrowLeft, CalendarDays, Check, ChevronDown, CircleDashed, Trash2, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useMoveSpace } from "@/components/vault/private-door";
import { TaskCategoryMenu } from "@/components/vault/task-category-menu";
import { CategoryLabel, StarButton, useTaskActions, WhenLabel } from "@/components/vault/task-parts";
import { useDraft } from "@/components/vault/use-draft";
import { closeTask } from "@/components/vault/use-place";
import { useVault } from "@/components/vault/vault-provider";
import { WhenPicker } from "@/components/vault/when-picker";
import { isEmptyTask, setWhen, taskCategoryOf, taskTitle, type Task } from "@/lib/vault/tasks";

/** Opens one task. Changes save by themselves; a task left empty is removed. Use `key={task.id}`. */
export function TaskEditor({ task }: { task: Task }) {
  const { data, commit } = useVault();
  const { draft, change, flush, forget } = useDraft(task);
  const { finish, reopen, remove } = useTaskActions();
  const moveSpace = useMoveSpace();
  const category = taskCategoryOf(data, draft);
  const isDone = draft.doneAt !== null;
  const empty = isEmptyTask(draft);

  /** For actions that save the task themselves and then close it. */
  const then = (action: () => void) => {
    forget();
    action();
    closeTask();
  };
  const close = () => {
    if (empty) return then(() => commit({ remove: data.tasks.some((saved) => saved.id === draft.id) ? [draft.id] : [] }));
    closeTask();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        showCloseButton={false}
        className="flex flex-col gap-0 bg-card p-0 max-sm:inset-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none sm:max-h-[85dvh] sm:max-w-xl"
      >
        <DialogTitle className="sr-only">{empty ? "New task" : taskTitle(draft)}</DialogTitle>

        <div className="flex items-center gap-1 px-2 pt-2 sm:px-3 sm:pt-3">
          <Button variant="ghost" size="icon-lg" onClick={close} aria-label="Back" className="sm:hidden">
            <ArrowLeft />
          </Button>
          <TaskCategoryMenu
            current={category?.id ?? null}
            onPick={(categoryId) => change({ ...draft, categoryId })}
            trigger={<Button variant="ghost" size="lg" aria-label={`Category: ${category?.name ?? "none"}`} className="max-w-[60%] min-w-0 shrink justify-start gap-2 font-normal" />}
          >
            {category ? <CategoryLabel category={category} /> : <><CircleDashed className="text-muted-foreground" /> No category</>}
            <ChevronDown className="text-muted-foreground" />
          </TaskCategoryMenu>
          <div className="ml-auto flex items-center gap-1">
            <StarButton task={draft} onChange={(important) => change({ ...draft, important })} className="size-9" />
            <Button variant="ghost" size="icon-lg" onClick={close} aria-label="Close" className="max-sm:hidden">
              <X />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 py-3 sm:px-6">
          <textarea
            value={draft.title}
            onChange={(event) => change({ ...draft, title: event.target.value.replace(/\n/g, " ") })}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              close();
            }}
            autoFocus={isEmptyTask(task)}
            rows={1}
            maxLength={200}
            placeholder="What do you want to do?"
            aria-label="Task"
            enterKeyHint="done"
            className="field-sizing-content w-full shrink-0 resize-none bg-transparent text-xl font-medium outline-none placeholder:text-muted-foreground"
          />
          <textarea
            value={draft.details}
            onChange={(event) => change({ ...draft, details: event.target.value })}
            maxLength={5000}
            placeholder="Details"
            aria-label="Details"
            className="field-sizing-content min-h-28 w-full flex-1 resize-none bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
        </div>

        <div className="border-t px-2 py-2 sm:px-4">
          <WhenPicker
            value={draft}
            onChange={(when) => change(setWhen(draft, when))}
            trigger={<Button variant="ghost" size="lg" aria-label="Date, time and repeat" className="max-w-full justify-start font-normal" />}
          >
            {draft.date ? <WhenLabel task={draft} /> : <><CalendarDays className="text-muted-foreground" /> Add a date</>}
          </WhenPicker>
        </div>
        <div className="flex items-center gap-1 border-t px-2 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] sm:px-4 sm:pb-2">
          <Button variant="ghost" size="icon-lg" aria-label="Delete" title="Delete" disabled={empty} onClick={() => then(() => remove([draft]))}>
            <Trash2 />
          </Button>
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={moveSpace.label}
            title={moveSpace.label}
            disabled={empty}
            onClick={() => {
              // Saved here first: the PIN screen can still be closed.
              flush();
              closeTask();
              moveSpace.run([draft]);
            }}
          >
            <moveSpace.Icon />
          </Button>
          <Button variant="ghost" size="lg" disabled={empty} onClick={() => then(() => (isDone ? reopen(draft) : finish(draft)))} className="ml-auto">
            {isDone ? <Undo2 /> : <Check />} {isDone ? "Not done yet" : "Mark as done"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
