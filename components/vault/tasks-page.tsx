"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronRight, CircleDashed, Plus, TextAlignStart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/vault/dialogs";
import { Message } from "@/components/vault/place-pages";
import { slideAlong } from "@/components/vault/slide";
import { TaskCategoryMenu } from "@/components/vault/task-category-menu";
import { CategoryLabel, DoneBox, StarButton, useTaskActions, WhenLabel } from "@/components/vault/task-parts";
import { openTask } from "@/components/vault/use-place";
import { useSyncState, useVault } from "@/components/vault/vault-provider";
import { dayLabel, useClock } from "@/components/vault/when";
import { WhenPicker } from "@/components/vault/when-picker";
import { cn } from "@/lib/utils";
import { dayOf, newTask, setWhen, taskCategoryOf, taskGroups, taskTitle, type Task } from "@/lib/vault/tasks";

const GROUPS = [
  ["late", "Late"],
  ["today", "Today"],
  ["next", "Next"],
  ["none", "No date"],
] as const;

/** Long enough to see the check, short enough to not wait for it */
const FINISH_DELAY = 350;
const SHOWN_DONE = 30;

/** Everything by day: what is late, today, next, without a day, and what is done. */
export function TasksPage() {
  const { data } = useVault();
  const sync = useSyncState();
  const { today } = useClock();
  const groups = taskGroups(data, today);

  return (
    <div className="mx-auto w-full max-w-4xl">
      <QuickAdd />
      {data.tasks.length === 0 && (
        <Message>{sync.status === "first" ? "Getting your tasks." : "No tasks yet. Use the plus button to add one."}</Message>
      )}
      {GROUPS.map(
        ([name, label]) =>
          groups[name].length > 0 && (
            <section key={name} aria-labelledby={`tasks-${name}`} className="mb-6">
              <h2 data-slide id={`tasks-${name}`} className={cn("mb-2 flex items-baseline gap-2 px-1 text-sm font-semibold", name === "late" && "text-destructive")}>
                {label} <span className="text-xs font-normal text-muted-foreground tabular-nums">{groups[name].length}</span>
              </h2>
              <TaskList tasks={groups[name]} hideDay={name === "today"} />
            </section>
          ),
      )}
      {groups.done.length > 0 && <DoneTasks tasks={groups.done} />}
    </div>
  );
}

function DoneTasks({ tasks }: { tasks: Task[] }) {
  const { remove } = useTaskActions();
  const [open, setOpen] = useState(false);
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState(false);
  const shown = all ? tasks : tasks.slice(0, SHOWN_DONE);

  return (
    <section>
      <div data-slide className="mb-2 flex h-8 items-center">
        <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)} className="-ml-1.5 text-muted-foreground aria-expanded:bg-transparent">
          <ChevronRight className={cn("transition-transform motion-reduce:transition-none", open && "rotate-90")} />
          Done <span className="text-xs font-normal tabular-nums">{tasks.length}</span>
        </Button>
        {open && (
          <Button variant="ghost" onClick={() => setAsking(true)} className="ml-auto text-muted-foreground">
            Delete all done
          </Button>
        )}
      </div>
      {open && <TaskList tasks={shown} />}
      {open && shown.length < tasks.length && (
        <Button variant="ghost" onClick={() => setAll(true)} className="mt-2 text-muted-foreground">
          Show {tasks.length - shown.length} more
        </Button>
      )}
      {asking && (
        <ConfirmDialog
          request={{
            title: tasks.length === 1 ? "Delete the done task?" : `Delete ${tasks.length} done tasks?`,
            text: "The tasks you still have to do stay.",
            action: "Delete",
            onConfirm: () => remove(tasks),
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </section>
  );
}

/** Rows with straight columns. Each draws its own part of the frame, so it can slide on its own. */
export function TaskList({ tasks, hideDay = false }: { tasks: Task[]; hideDay?: boolean }) {
  return (
    <ul className="@container">
      {tasks.map((task) => (
        <TaskRow key={task.id} task={task} hideDay={hideDay} />
      ))}
    </ul>
  );
}

const columns = "@2xl:grid-cols-[minmax(0,1fr)_9rem_12rem]";

function TaskRow({ task, hideDay }: { task: Task; hideDay: boolean }) {
  const { data, commit } = useVault();
  const { today } = useClock();
  const { finish, reopen } = useTaskActions();
  const [finishing, setFinishing] = useState(false);
  /** What still has to be saved after the check was shown */
  const waiting = useRef<{ run: () => void; timer: ReturnType<typeof setTimeout> } | null>(null);

  // Leaving the page or putting the tab away doesn't wait.
  useEffect(() => {
    const now = () => {
      if (!waiting.current) return;
      clearTimeout(waiting.current.timer);
      const { run } = waiting.current;
      waiting.current = null;
      run();
    };
    const onHide = () => document.visibilityState === "hidden" && now();
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      now();
    };
  }, []);

  const done = task.doneAt !== null || finishing;
  const category = taskCategoryOf(data, task);
  const name = taskTitle(task);

  const onCheck = (checked: boolean) => {
    if (task.doneAt !== null) return slideAlong(() => reopen(task));
    if (waiting.current) clearTimeout(waiting.current.timer);
    waiting.current = null;
    setFinishing(checked);
    if (!checked) return;
    const timer = setTimeout(() => {
      waiting.current = null;
      slideAlong(() => {
        finish(task);
        // A repeating task can stay in the same list.
        setFinishing(false);
      });
    }, FINISH_DELAY);
    waiting.current = { run: () => finish(task), timer };
  };

  const when =
    task.doneAt !== null ? <span className="truncate">{dayLabel(dayOf(new Date(task.doneAt)), today)}</span> : <WhenLabel task={task} short={hideDay} />;
  const hasWhen = task.doneAt !== null || (task.date !== null && (!hideDay || task.time !== null || task.repeat !== null));

  return (
    <li data-slide className="relative flex items-start gap-3 border-x border-b bg-card py-2.5 pr-2 pl-3.5 first:rounded-t-xl first:border-t last:rounded-b-xl">
      {/* Covers the row, so a click anywhere opens the task. The buttons sit above it. */}
      <button
        type="button"
        onClick={() => openTask(task.id)}
        aria-label={`Open ${name}`}
        className="absolute inset-0 rounded-[inherit] outline-none hover:bg-foreground/[0.025] focus-visible:ring-3 focus-visible:ring-ring/50"
      />
      <DoneBox checked={done} onCheckedChange={onCheck} aria-label={`Done: ${name}`} className="z-[1] mt-1" />
      <div className={cn("pointer-events-none grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-0.5 self-center @2xl:items-center", columns)}>
        <p className={cn("col-span-2 flex min-w-0 items-center gap-2 py-0.5 @2xl:col-span-1", done && "text-muted-foreground line-through")}>
          <span className="line-clamp-3 min-w-0 wrap-anywhere">{name}</span>
          {task.details.trim() && task.title.trim() && <TextAlignStart aria-label="Has details" className="size-3.5 shrink-0 text-muted-foreground" />}
        </p>
        {(category || hasWhen) && (
          <>
            <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground @2xl:text-sm">{category && <CategoryLabel category={category} />}</p>
            <div className="flex min-w-0 text-xs text-muted-foreground @2xl:text-sm">{when}</div>
          </>
        )}
      </div>
      <StarButton task={task} onChange={(important) => slideAlong(() => commit({ save: [{ ...task, important }] }))} className="z-[1]" />
    </li>
  );
}

/** Laptops: write a task and press Enter. */
function QuickAdd() {
  const { data, commit } = useVault();
  const [task, setTask] = useState(() => newTask());
  const input = useRef<HTMLInputElement>(null);
  const category = taskCategoryOf(data, task);

  const add = () => {
    const title = task.title.trim();
    if (!title) return;
    slideAlong(() => {
      commit({ save: [{ ...task, title, createdAt: Date.now() }] });
      setTask(newTask());
    });
    input.current?.focus();
  };

  return (
    <form
      data-slide
      onSubmit={(event) => {
        // The dialog for a new category is a form too, and React passes its events on to here.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        add();
      }}
      className="mb-6 flex items-center gap-1 rounded-xl border border-dashed border-input pr-2 pl-3.5 focus-within:border-solid focus-within:border-ring focus-within:bg-card max-md:hidden"
    >
      <Plus className="size-5 shrink-0 text-muted-foreground" />
      <input
        ref={input}
        value={task.title}
        onChange={(event) => setTask({ ...task, title: event.target.value })}
        maxLength={200}
        placeholder="Add a task"
        aria-label="Add a task"
        autoComplete="off"
        className="h-12 min-w-0 flex-1 bg-transparent pl-2 text-base outline-none placeholder:text-muted-foreground"
      />
      <TaskCategoryMenu
        align="end"
        current={category?.id ?? null}
        onPick={(categoryId) => setTask((current) => ({ ...current, categoryId }))}
        trigger={<Button type="button" variant="ghost" size="lg" aria-label={`Category: ${category?.name ?? "none"}`} className="max-w-40 font-normal text-muted-foreground" />}
      >
        {category ? <CategoryLabel category={category} /> : <CircleDashed />}
        {!category && "Category"}
      </TaskCategoryMenu>
      <WhenPicker
        align="end"
        value={task}
        onChange={(when) => setTask((current) => setWhen(current, when))}
        trigger={<Button type="button" variant="ghost" size="lg" aria-label="Date and time" className="font-normal text-muted-foreground" />}
      >
        {task.date ? <WhenLabel task={task} /> : <><CalendarDays /> Date</>}
      </WhenPicker>
      {task.title.trim() && <Button type="submit">Add</Button>}
    </form>
  );
}
