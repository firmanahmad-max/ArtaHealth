import { describe, it, expect } from "vitest";
import { gregorianToHijri, sunnahFastingOn } from "../fasting/hijri.ts";
import { ramadanEstimate, isPlausibleRamadanRange, effectiveFasting, addDaysKey } from "../fasting/ramadan-dates.ts";
import { buildIftarReminder, IFTAR_REMINDER_OFFSET_MIN } from "../fasting/reminders.ts";
import { buildReminder } from "../notifications.ts";
import { insightContextSchema } from "../ai/contracts.ts";

describe("konversi Hijriah — regresi pembulatan bulan", () => {
  it("cocok dengan kalender islamic-civil (ICU) setiap hari selama 6 tahun", () => {
    const f = new Intl.DateTimeFormat("en-u-ca-islamic-civil", { day: "numeric", month: "numeric", timeZone: "UTC" });
    for (let k = "2025-01-01"; k < "2031-01-01"; k = addDaysKey(k, 1)) {
      const [y, m, d] = k.split("-").map(Number);
      const h = gregorianToHijri(y!, m!, d!);
      const p = Object.fromEntries(f.formatToParts(new Date(`${k}T00:00:00Z`)).map((x) => [x.type, x.value]));
      expect(`${k} ${h.month}/${h.day}`).toBe(`${k} ${p.month}/${p.day}`);
    }
  });

  it("puasa Arafah jatuh sehari sebelum Iduladha (27 Mei 2026)", () => {
    expect(sunnahFastingOn(2026, 5, 26, 2, ["arafah"])).toEqual(["arafah"]);
    expect(sunnahFastingOn(2026, 5, 27, 3, ["arafah"])).toEqual([]);
  });
});

describe("perkiraan Ramadan", () => {
  it("dari Desember 2026 → 8 Feb – 9 Mar 2027 (30 hari)", () => {
    expect(ramadanEstimate("2026-12-27")).toEqual({ start: "2027-02-08", end: "2027-03-09" });
  });
  it("di tengah Ramadan → Ramadan yang sedang berjalan; sehari setelahnya → tahun depan", () => {
    expect(ramadanEstimate("2027-02-20").start).toBe("2027-02-08");
    expect(ramadanEstimate("2027-03-09").start).toBe("2027-02-08");
    expect(ramadanEstimate("2027-03-10").start).toBe("2028-01-28");
  });
  it("rentang wajar: geser isbat & mulai di tengah sah; rentang asal ditolak", () => {
    expect(isPlausibleRamadanRange("2027-02-09", "2027-03-10")).toBe(true);
    expect(isPlausibleRamadanRange("2027-02-07", "2027-03-08")).toBe(true);
    expect(isPlausibleRamadanRange("2027-02-20", "2027-03-09")).toBe(true);
    expect(isPlausibleRamadanRange("2026-12-27", "2027-01-25")).toBe(false); // default lama "hari ini"
    expect(isPlausibleRamadanRange("2027-02-18", "2027-03-19")).toBe(false); // salah tulis dokumen lama
    expect(isPlausibleRamadanRange("2027-03-09", "2027-02-08")).toBe(false);
  });
});

describe("status puasa efektif", () => {
  const on = { ramadanEnabled: true, ramadanStart: "2027-02-08", ramadanEnd: "2027-03-09" };
  it("Mode Ramadan aktif tanpa penanda harian → puasa; di luar rentang → tidak", () => {
    expect(effectiveFasting({ ...on, dateKey: "2027-02-10" })).toBe(true);
    expect(effectiveFasting({ ...on, dateKey: "2027-02-10", dayStatus: null })).toBe(true);
    expect(effectiveFasting({ ...on, dateKey: "2027-02-07" })).toBe(false);
    expect(effectiveFasting({ ...on, dateKey: "2027-03-10" })).toBe(false);
  });
  it("pilihan eksplisit menang di kedua arah", () => {
    expect(effectiveFasting({ ...on, dateKey: "2027-02-10", dayStatus: "not_fasting" })).toBe(false);
    expect(effectiveFasting({ ramadanEnabled: false, ramadanStart: null, ramadanEnd: null, dateKey: "2026-12-28", dayStatus: "fasting" })).toBe(true);
  });
  it("mode mati atau rentang tak wajar → tak ada default puasa", () => {
    expect(effectiveFasting({ ...on, ramadanEnabled: false, dateKey: "2027-02-10" })).toBe(false);
    expect(effectiveFasting({ ramadanEnabled: true, ramadanStart: "2026-12-27", ramadanEnd: "2027-01-25", dateKey: "2026-12-28" })).toBe(false);
  });
});

describe("pengingat saat puasa", () => {
  it("jendela berbuka tertangkap cron per jam TEPAT sekali untuk maghrib menit berapa pun", () => {
    for (let maghrib = 17 * 60 + 15; maghrib <= 19 * 60; maghrib++) {
      const hits = Array.from({ length: 24 }, (_, h) => h * 60 + 5).filter((nowMinutes) =>
        buildIftarReminder({ nowMinutes, maghribMinutes: maghrib, reminderOffsetMin: IFTAR_REMINDER_OFFSET_MIN }));
      expect(hits).toHaveLength(1);
    }
  });
  it("puasa → tak ada ajakan minum siang; pengingat lain tetap jalan", () => {
    const ctx = insightContextSchema.parse({
      date: "2027-02-10", score: { today: 50 }, hydration: { totalMl: 500, targetMl: 2500, pct: 20 },
      habits: { completed: 1, total: 2 },
    });
    expect(buildReminder(ctx, { hour: 14 })!.kind).toBe("hydration");
    expect(buildReminder(ctx, { hour: 14, fasting: true })).toBeNull();
    expect(buildReminder(ctx, { hour: 19, fasting: true })!.kind).toBe("habit");
  });
});
