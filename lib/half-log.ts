/**
 * The week's answers on /log before all three are in. Module scope, so a language switch,
 * which remounts the page, keeps them; they go when the tab does. They belong to the week
 * they were given in: kept without it, two answers dropped one week were already pressed the
 * next, and a single tap saved all three.
 *
 * Its own module so that `clearAllDeviceData` can clear it without importing the log.
 */
import type { LogLevel } from "./skin-log";
import type { Axis } from "./texture-type";

export type HalfAnswers = Partial<Record<Axis, LogLevel>>;

let held: { week: number; answers: HalfAnswers } | null = null;

export function keepHalfLog(week: number, answers: HalfAnswers): void {
  held = Object.keys(answers).length ? { week, answers } : null;
}

export function halfLog(week: number): HalfAnswers {
  return held?.week === week ? held.answers : {};
}

export function clearHalfLog(): void {
  held = null;
}
