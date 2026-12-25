"use client";

import { CalendarDays, Repeat2, Star, Tag } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { PaintedIcon } from "@/components/vault/colors";
import { useVault } from "@/components/vault/vault-provider";
import { dayLabel, REPEATS, timeLabel, useClock } from "@/components/vault/when";
import { cn } from "@/lib/utils";
import { finishTask, isLate, type Task, type TaskCategory } from "@/lib/vault/tasks";

/** Deleted tasks don't go to the trash, so there is more time to change your mind. */
export const LONG_UNDO = 10_000;

/** What you can do to a task. The big things can be undone. */
export function useTaskActions() {
  const { commit } = useVault();
  const { today } = useClock();
  return {
    finish: (task: Task) => {
      const [saved, ...done] = finishTask(task, today);
      commit({ save: [saved, ...done] });
      toast(saved.date && saved.doneAt === null ? `Done. Next: ${dayLabel(saved.date, today)}` : "Done", {
        action: { label: "Undo", onClick: () => commit({ save: [task], remove: done.map((copy) => copy.id) }) },
      });
    },
    reopen: (task: Task) => commit({ save: [{ ...task, doneAt: null }] }),
    remove: (tasks: Task[]) => {
      commit({ remove: tasks.map((task) => task.id) });
      toast(tasks.length === 1 ? "Task deleted" : `${tasks.length} tasks deleted`, {
        duration: LONG_UNDO,
        action: { label: "Undo", onClick: () => commit({ save: tasks }) },
      });
    },
  };
}

/** The round box of a task */
export function DoneBox({ className, ...props }: React.ComponentProps<typeof Checkbox>) {
  return (
    <Checkbox
      className={cn(
        "size-5 rounded-full border-foreground/35 data-checked:border-brand data-checked:bg-brand data-checked:text-white dark:data-checked:bg-brand",
        className,
      )}
      {...props}
    />
  );
}

export function StarButton({ task, onChange, className }: { task: Task; onChange: (important: boolean) => void; className?: string }) {
  const label = task.important ? "Not important" : "Important";
  return (
    <button
      type="button"
      onClick={() => onChange(!task.important)}
      aria-label="Important"
      aria-pressed={task.important}
      title={label}
      className={cn("flex size-7 shrink-0 items-center justify-center rounded-lg outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50", className)}
    >
      {task.important ? <PaintedIcon icon={Star} color="yellow" className="size-4" /> : <Star className="size-4 text-muted-foreground/50" />}
    </button>
  );
}

export const CategoryLabel = ({ category }: { category: TaskCategory }) => (
  <>
    <PaintedIcon icon={Tag} color={category.color} className="size-3.5" />
    <span className="truncate">{category.name}</span>
  </>
);

/** Day, time and repeating in words. `short` leaves "Today" out, for a list with that name. */
export function WhenLabel({ task, short = false }: { task: Task; short?: boolean }) {
  const { today, time } = useClock();
  if (!task.date) return null;
  const words = [short ? null : dayLabel(task.date, today), task.time && timeLabel(task.time)].filter(Boolean).join(", ");
  if (!words && !task.repeat) return null;
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5", isLate(task, today, time) && "text-destructive")}>
      {words && <CalendarDays className="size-3.5 shrink-0" />}
      <span className="truncate">{words || REPEATS[task.repeat!]}</span>
      {task.repeat && <Repeat2 aria-label={words ? REPEATS[task.repeat] : undefined} className="size-3.5 shrink-0" />}
    </span>
  );
}
