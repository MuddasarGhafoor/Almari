/**
 * Tasks have their own page and their own categories, apart from the notes. A day is kept as
 * "2026-12-25" and a time as "17:30", without a time zone: "tomorrow at 9" stays that when traveling.
 */

import { newId, type Change, type PlaceColor, type VaultData } from "./model.ts";

export type Repeat = "day" | "week" | "month";
export type Task = {
  type: "task";
  id: string;
  title: string;
  details: string;
  /** null = no category */
  categoryId: string | null;
  date: string | null;
  /** Only together with a date */
  time: string | null;
  /** Only together with a date */
  repeat: Repeat | null;
  /** The day the repeating started: "every month on the 31st" is the 28th in February and the 31st again in March. */
  repeatFrom: string | null;
  important: boolean;
  doneAt: number | null;
  createdAt: number;
};
export type TaskCategory = { type: "task-category"; id: string; name: string; color?: PlaceColor; createdAt: number };
export type When = Pick<Task, "date" | "time" | "repeat">;

export function newTask(part: Partial<Task> = {}, now = Date.now()): Task {
  return {
    type: "task",
    id: newId(),
    title: "",
    details: "",
    categoryId: null,
    date: null,
    time: null,
    repeat: null,
    repeatFrom: null,
    important: false,
    doneAt: null,
    createdAt: now,
    ...part,
  };
}

export const isEmptyTask = (task: Task) => !task.title.trim() && !task.details.trim();
/** Something to call it, also when only the details were written. */
export const taskTitle = (task: Task) => task.title.trim() || task.details.trim().split("\n")[0] || "Task without a name";

// --- Days and times --------------------------------------------------------------------------

const two = (value: number) => String(value).padStart(2, "0");
/** The day and time on this device's clock */
export const dayOf = (date: Date) => `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
export const timeOf = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;

/** Noon, so summer time can't move it to another day */
export const dateOf = (day: string, time = "12:00") => new Date(`${day}T${time}:00`);

export function addDays(day: string, days: number): string {
  const date = dateOf(day);
  date.setDate(date.getDate() + days);
  return dayOf(date);
}

/** The same day in another month, or the last one if that month is shorter. */
export function addMonths(day: string, months: number): string {
  const [year, month, dayOfMonth] = day.split("-").map(Number);
  const last = new Date(year, month + months, 0, 12);
  return dayOf(new Date(last.getFullYear(), last.getMonth(), Math.min(dayOfMonth, last.getDate()), 12));
}

/** A new day, time or repeating. Without a day there is no time and no repeating. */
export const setWhen = (task: Task, when: When): Task => ({
  ...task,
  date: when.date,
  time: when.date ? when.time : null,
  repeat: when.date ? when.repeat : null,
  repeatFrom: !when.date || !when.repeat ? null : when.date === task.date && when.repeat === task.repeat ? (task.repeatFrom ?? when.date) : when.date,
});

/** When a repeating task comes next: after its own day, and never in the past. */
export function nextDay(task: Task, today: string): string | null {
  if (!task.date || !task.repeat) return null;
  const from = task.repeatFrom ?? task.date;
  const after = task.date > today ? task.date : today;
  for (let step = 1; ; step++) {
    const day = task.repeat === "month" ? addMonths(from, step) : addDays(from, step * (task.repeat === "week" ? 7 : 1));
    if (day > after) return day;
  }
}

/** Late: its day is over, or its time today. */
export const isLate = (task: Task, today: string, time: string) =>
  task.doneAt === null && task.date !== null && (task.date < today || (task.date === today && task.time !== null && task.time < time));

// --- Reading ---------------------------------------------------------------------------------

export const taskCategoryOf = (data: VaultData, task: Task): TaskCategory | null =>
  data.taskCategories.find((category) => category.id === task.categoryId) ?? null;

export const sortedTaskCategories = (data: VaultData) =>
  [...data.taskCategories].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));

export const openTasks = (data: VaultData) => data.tasks.filter((task) => task.doneAt === null);

/** By day, the important ones first, then by time. The newest first between equals. */
const byWhen = (a: Task, b: Task) =>
  compare(a.date ?? "", b.date ?? "") ||
  Number(b.important) - Number(a.important) ||
  // After every real time
  compare(a.time ?? "~", b.time ?? "~") ||
  b.createdAt - a.createdAt ||
  compare(a.id, b.id);
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export type TaskGroups = Record<"late" | "today" | "next" | "none" | "done", Task[]>;

/** The parts of the tasks page. */
export function taskGroups(data: VaultData, today: string): TaskGroups {
  const groups: TaskGroups = { late: [], today: [], next: [], none: [], done: [] };
  for (const task of data.tasks) {
    const name =
      task.doneAt !== null ? "done" : task.date === null ? "none" : task.date < today ? "late" : task.date === today ? "today" : "next";
    groups[name].push(task);
  }
  for (const name of ["late", "today", "next", "none"] as const) groups[name].sort(byWhen);
  groups.done.sort((a, b) => b.doneAt! - a.doneAt! || compare(a.id, b.id));
  return groups;
}

/** Tasks that contain every word, also by category. The done ones come last. */
export function searchTasks(data: VaultData, query: string): Task[] {
  const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  return data.tasks
    .filter((task) => {
      const text = `${task.title}\n${task.details}\n${taskCategoryOf(data, task)?.name ?? ""}`.toLocaleLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => Number(a.doneAt !== null) - Number(b.doneAt !== null) || compare(a.date ?? "~", b.date ?? "~") || byWhen(a, b));
}

// --- Changing --------------------------------------------------------------------------------

/** Done. A repeating task moves on to its next day, and what was done stays as a task of its own. */
export function finishTask(task: Task, today: string, now = Date.now()): Task[] {
  const next = nextDay(task, today);
  if (!next) return [{ ...task, doneAt: now }];
  const done: Task = { ...task, id: newId(), repeat: null, repeatFrom: null, doneAt: now };
  return [{ ...task, date: next, repeatFrom: task.repeatFrom ?? task.date }, done];
}

/** Its tasks stay, without a category. */
export const deleteTaskCategory = (data: VaultData, id: string): Change => ({
  save: data.tasks.filter((task) => task.categoryId === id).map((task) => ({ ...task, categoryId: null })),
  remove: [id],
});
