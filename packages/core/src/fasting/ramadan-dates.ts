import { gregorianToHijri } from "./hijri.ts";

/**
 * Tanggal Ramadan & status puasa efektif — DETERMINISTIK, dipakai BERSAMA oleh web dan Edge
 * Function `send-reminders` agar keduanya tak pernah berbeda pendapat soal "hari ini puasa?".
 *
 * Tanggal di sini PERKIRAAN (Hijriah tabular, ±1–2 hari). Tanggal final dikonfirmasi pengguna
 * mengikuti sidang isbat (addendum-ramadan §4) — engine hanya mengisi nilai awal & menolak
 * rentang yang jelas bukan Ramadan.
 */

export interface RamadanRange { start: string; end: string }

/** Selisih maksimum dari perkiraan yang masih wajar (isbat / rukyat / komunitas berbeda metode). */
export const RAMADAN_DATE_TOLERANCE_DAYS = 3;

const RAMADAN = 9;

export function addDaysKey(dateKey: string, n: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}

const hijriOf = (dateKey: string) => {
  const [y, m, d] = dateKey.split("-").map(Number);
  return gregorianToHijri(y!, m!, d!);
};

/** Ramadan yang sedang berjalan pada `dateKey`, atau yang berikutnya. */
export function ramadanEstimate(dateKey: string): RamadanRange {
  let key = dateKey;
  while (hijriOf(key).month !== RAMADAN) key = addDaysKey(key, 1);
  const start = addDaysKey(key, 1 - hijriOf(key).day);
  let end = key;
  while (hijriOf(addDaysKey(end, 1)).month === RAMADAN) end = addDaysKey(end, 1);
  return { start, end };
}

/** Rentang berada di dalam Ramadan sungguhan (± toleransi)? Mulai di tengah Ramadan tetap sah. */
export function isPlausibleRamadanRange(start: string, end: string): boolean {
  if (end < start) return false;
  const est = ramadanEstimate(start);
  return start >= addDaysKey(est.start, -RAMADAN_DATE_TOLERANCE_DAYS) &&
    end <= addDaysKey(est.end, RAMADAN_DATE_TOLERANCE_DAYS);
}

export interface EffectiveFastingInput {
  dateKey: string;
  /** status baris `fasting_days` hari itu; null/undefined bila belum ditandai */
  dayStatus?: string | null;
  ramadanEnabled: boolean;
  ramadanStart: string | null;
  ramadanEnd: string | null;
}

/**
 * Status puasa EFEKTIF: pilihan eksplisit pengguna selalu menang; tanpa pilihan, hari dalam rentang
 * Mode Ramadan default puasa (addendum-ramadan §3.1). Rentang tak wajar → tak ada default.
 */
export function effectiveFasting(i: EffectiveFastingInput): boolean {
  if (i.dayStatus) return i.dayStatus === "fasting";
  if (!i.ramadanEnabled || !i.ramadanStart || !i.ramadanEnd) return false;
  return i.dateKey >= i.ramadanStart && i.dateKey <= i.ramadanEnd &&
    isPlausibleRamadanRange(i.ramadanStart, i.ramadanEnd);
}
