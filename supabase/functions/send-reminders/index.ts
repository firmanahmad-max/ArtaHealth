// ArtaHealth · Edge Function `send-reminders`
// Mengirim pengingat push yang SELALU personal (ui-ux-spec §6 poin 5).
// Isi pesan ditentukan mesin deterministik packages/core/src/notifications.ts —
// bila tidak ada yang personal untuk disampaikan, tidak ada yang dikirim.
//
// Dipicu pg_cron tiap jam (migration 0009). Untuk tiap profil: hitung konteks
// hari lokalnya, tanya buildReminder, lalu kirim ke semua perangkat aktif.
// Dedup dijaga tabel reminder_log (PK profile_id+date+kind).
//
// Deploy: supabase functions deploy send-reminders
// Butuh env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:...)

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { aggregateDayInputs } from "../../../packages/core/src/aggregate.ts";
import { computeHealthScore } from "../../../packages/core/src/scoring/health-score.ts";
import { buildReminder, type ReminderKind } from "../../../packages/core/src/notifications.ts";
import { isScheduledOn, isoWeekdayOf } from "../../../packages/core/src/habits.ts";
import { computePrayerTimes } from "../../../packages/core/src/fasting/prayer-times.ts";
import {
  buildSahurReminder, buildIftarReminder, IFTAR_REMINDER_OFFSET_MIN,
} from "../../../packages/core/src/fasting/reminders.ts";
import { effectiveFasting } from "../../../packages/core/src/fasting/ramadan-dates.ts";
import {
  localDateKey, localHour, localMinuteOfDay, tzOffsetMinutes, utcRangeForLocalDate,
} from "../../../packages/core/src/timezone.ts";
import type { InsightContext } from "../../../packages/core/src/ai/contracts.ts";
import {
  buildWeeklyPush, weeklyMetrics, mondayOf, dayStreak,
  WEEKLY_PUSH_WEEKDAY, WEEKLY_PUSH_FROM_HOUR, WEEKLY_PUSH_UNTIL_HOUR,
} from "../../../packages/core/src/weekly-push.ts";
import { normalizeMuted, mutedKinds, isKindMuted } from "../../../packages/core/src/notification-prefs.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const vapidPublic = Deno.env.get("VAPID_PUBLIC_KEY");
  const vapidPrivate = Deno.env.get("VAPID_PRIVATE_KEY");
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") ?? "mailto:halo@artahealth.id";
  if (!vapidPublic || !vapidPrivate) return json({ error: "VAPID belum dikonfigurasi" }, 500);
  try {
    webpush.setVapidDetails(vapidSubject, vapidPublic, vapidPrivate);
  } catch (e) {
    // kunci/subject tidak valid → pesan jelas, bukan 500 opaque
    return json({ error: `VAPID setup gagal: ${(e as Error).message}` }, 500);
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
  const now = new Date();
  // Push Ringkasan Mingguan: sakelar via secret (`supabase secrets set WEEKLY_PUSH=1`), tanpa redeploy.
  const weeklyPushOn = Deno.env.get("WEEKLY_PUSH") === "1";

  // hanya profil yang punya perangkat aktif — sisanya tidak perlu dihitung
  const { data: devices, error: devicesErr } = await supabase
    .from("push_devices")
    .select("id, profile_id, endpoint, p256dh, auth")
    .is("revoked_at", null);
  if (devicesErr) return json({ error: devicesErr.message }, 500);
  if (!devices || devices.length === 0) return json({ sent: 0, skipped: 0 });

  // Mode uji: kirim notifikasi statis ke semua perangkat aktif, lewati mesin
  // pengingat & jam istirahat. Untuk memverifikasi setup push kapan pun.
  if (new URL(req.url).searchParams.get("test") === "1") {
    const payload = JSON.stringify({
      title: "ArtaHealth", body: "Notifikasi uji — pengingat Anda aktif ✓", url: "/", kind: "test",
    });
    let sent = 0;
    for (const device of devices) {
      try {
        await webpush.sendNotification(
          { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
          payload,
        );
        sent++;
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) {
          await supabase.from("push_devices").update({ revoked_at: new Date().toISOString() }).eq("id", device.id);
        }
      }
    }
    return json({ test: true, sent, devices: devices.length });
  }

  const byProfile = new Map<string, typeof devices>();
  for (const d of devices) {
    if (!byProfile.has(d.profile_id)) byProfile.set(d.profile_id, []);
    byProfile.get(d.profile_id)!.push(d);
  }

  const { data: profiles, error: profilesErr } = await supabase
    .from("profiles")
    .select("id, timezone, target_hydration_ml, target_steps")
    .in("id", [...byProfile.keys()])
    .is("deleted_at", null);
  if (profilesErr) return json({ error: profilesErr.message }, 500);

  // Kategori yang dibisukan per profil (migration 0031). Gagal/tabel belum ada → tak ada yang
  // dibisukan (perilaku lama), jangan hentikan pengiriman.
  const mutedBy = new Map<string, unknown>();
  {
    const { data: prefRows, error: prefsErr } = await supabase
      .from("notification_prefs").select("profile_id, muted").in("profile_id", [...byProfile.keys()]);
    if (prefsErr) console.error(`notification_prefs tak terbaca: ${prefsErr.message}`);
    for (const r of (prefRows ?? []) as { profile_id: string; muted: unknown }[]) mutedBy.set(r.profile_id, r.muted);
  }

  let sent = 0;
  let skipped = 0;
  const failures: string[] = [];

  for (const profile of profiles ?? []) {
    try {
      const tz = profile.timezone || "Asia/Jakarta";
      const muted = normalizeMuted(mutedBy.get(profile.id));
      const hour = localHour(now, tz);
      const dateKey = localDateKey(now, tz);
      const { startUtc, endUtc } = utcRangeForLocalDate(dateKey, tz);
      const startIso = startUtc.toISOString();
      const endIso = endUtc.toISOString();

      const rows = <T,>(res: { data: unknown }): T[] => (res.data ?? []) as T[];
      const inRange = (table: string, col: string, cols: string) =>
        supabase.from(table).select(cols).eq("profile_id", profile.id)
          .is("deleted_at", null).gte(col, startIso).lt(col, endIso);

      const [hydration, sleep, activity, habits, completions, alreadySent] = await Promise.all([
        inRange("hydration_logs", "logged_at", "volume_ml"),
        inRange("sleep_logs", "sleep_end", "sleep_start, sleep_end"),
        inRange("activity_logs", "logged_at", "duration_min, steps"),
        supabase.from("habits").select("id, schedule").eq("profile_id", profile.id)
          .eq("is_active", true).is("deleted_at", null),
        supabase.from("habit_completions").select("habit_id").eq("profile_id", profile.id)
          .eq("date", dateKey).is("deleted_at", null),
        supabase.from("reminder_log").select("kind").eq("profile_id", profile.id).eq("date", dateKey),
      ]);

      const weekday = isoWeekdayOf(dateKey);
      const scheduled = rows<{ id: string; schedule: { days?: unknown } | null }>(habits)
        .filter((h) => isScheduledOn(h.schedule, weekday));
      const done = new Set(rows<{ habit_id: string }>(completions).map((c) => c.habit_id));

      const inputs = aggregateDayInputs(
        {
          hydration: rows<{ volume_ml: number }>(hydration).map((r) => ({ volumeMl: r.volume_ml })),
          sleep: rows<{ sleep_start: string; sleep_end: string }>(sleep)
            .map((r) => ({ sleepStart: r.sleep_start, sleepEnd: r.sleep_end })),
          activity: rows<{ duration_min: number | null; steps: number | null }>(activity)
            .map((r) => ({ durationMin: r.duration_min, steps: r.steps })),
          habits: scheduled.length > 0
            ? { completed: scheduled.filter((h) => done.has(h.id)).length, total: scheduled.length }
            : undefined,
        },
        { hydrationMl: profile.target_hydration_ml ?? 2500, steps: profile.target_steps ?? 8000 },
      );

      const context: InsightContext = {
        date: dateKey,
        score: { today: computeHealthScore(inputs).score, deltaReason: [] },
        ...(inputs.sleep ? { sleep: { durationMin: inputs.sleep.durationMin } } : {}),
        ...(inputs.hydration
          ? {
              hydration: {
                totalMl: inputs.hydration.intakeMl,
                targetMl: inputs.hydration.targetMl,
                pct: Math.round((inputs.hydration.intakeMl / inputs.hydration.targetMl) * 100),
              },
            }
          : {}),
        ...(inputs.activity
          ? {
              activity: {
                ...(inputs.activity.steps !== undefined ? { steps: inputs.activity.steps } : {}),
                target: inputs.activity.stepTarget,
              },
            }
          : {}),
        ...(inputs.habits ? { habits: inputs.habits } : {}),
      };

      // ── Pengingat sahur (Mode Ramadan) ──────────────────────────────────
      // Terisolasi & defensif: kegagalan/ketiadaan data puasa TIDAK boleh
      // mengganggu pengingat reguler. Status puasa memakai aturan yang SAMA dgn
      // aplikasi (effectiveFasting): penanda harian menang; tanpa penanda, Mode Ramadan
      // = puasa. Push sahur/berbuka butuh koordinat (tanpa lokasi waktunya bisa salah).
      // Berjalan SEBELUM buildReminder karena jam pra-fajar biasanya menghasilkan
      // reminder reguler null (jam tenang), tapi sahur justru saat itu.
      let fastingToday = false;
      try {
        const [fs, fd] = await Promise.all([
          supabase.from("fasting_settings")
            .select("ramadan_enabled, ramadan_start, ramadan_end, latitude, longitude, sahur_reminder_min, time_correction")
            .eq("profile_id", profile.id).maybeSingle(),
          supabase.from("fasting_days").select("status")
            .eq("profile_id", profile.id).eq("date", dateKey).maybeSingle(),
        ]);
        // Gagal baca → jangan menebak: bisa jadi pengguna menandai tidak puasa hari ini.
        const fastingErr = fs.error ?? fd.error;
        if (fastingErr) throw new Error(fastingErr.message);
        const fsettings = fs.data as {
          ramadan_enabled: boolean; ramadan_start: string | null; ramadan_end: string | null;
          latitude: number | null; longitude: number | null;
          sahur_reminder_min: number | null; time_correction: Record<string, number> | null;
        } | null;
        fastingToday = effectiveFasting({
          dateKey,
          dayStatus: (fd.data as { status?: string } | null)?.status,
          ramadanEnabled: fsettings?.ramadan_enabled ?? false,
          ramadanStart: fsettings?.ramadan_start ?? null,
          ramadanEnd: fsettings?.ramadan_end ?? null,
        });

        if (fastingToday && fsettings && fsettings.latitude != null && fsettings.longitude != null) {
          const [y, mo, d] = dateKey.split("-").map(Number);
          const times = computePrayerTimes({
            year: y, month: mo, day: d,
            coords: { latitude: fsettings.latitude, longitude: fsettings.longitude },
            timezoneOffset: tzOffsetMinutes(now, tz) / 60,
            params: { corrections: fsettings.time_correction ?? {} },
          });
          const sahur = buildSahurReminder({
            nowMinutes: localMinuteOfDay(now, tz),
            imsakMinutes: times.imsak,
            reminderOffsetMin: fsettings.sahur_reminder_min ?? 60,
            hydration: context.hydration
              ? { totalMl: context.hydration.totalMl, targetMl: context.hydration.targetMl }
              : undefined,
          });
          if (sahur && !isKindMuted("sahur", muted)) {
            // klaim slot dedup 'sahur' lebih dulu (sekali per hari per profil)
            const { error: sahurClaim } = await supabase.from("reminder_log")
              .insert({ profile_id: profile.id, date: dateKey, kind: "sahur" });
            if (!sahurClaim) {
              const sahurPayload = JSON.stringify({
                title: sahur.title, body: sahur.body, url: sahur.url, kind: "sahur",
              });
              for (const device of byProfile.get(profile.id) ?? []) {
                try {
                  await webpush.sendNotification(
                    { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
                    sahurPayload,
                  );
                  sent++;
                  await supabase.from("push_devices")
                    .update({ last_used_at: new Date().toISOString() }).eq("id", device.id);
                } catch (e) {
                  const status = (e as { statusCode?: number }).statusCode;
                  if (status === 404 || status === 410) {
                    await supabase.from("push_devices")
                      .update({ revoked_at: new Date().toISOString() }).eq("id", device.id);
                  }
                }
              }
            }
          }

          // ── Pengingat berbuka/iftar (RW-5) ── jendela pra-maghrib, dedup slot 'iftar'.
          const iftar = buildIftarReminder({
            nowMinutes: localMinuteOfDay(now, tz),
            maghribMinutes: times.maghrib,
            reminderOffsetMin: IFTAR_REMINDER_OFFSET_MIN,
            hydration: context.hydration
              ? { totalMl: context.hydration.totalMl, targetMl: context.hydration.targetMl }
              : undefined,
          });
          if (iftar && !isKindMuted("iftar", muted)) {
            const { error: iftarClaim } = await supabase.from("reminder_log")
              .insert({ profile_id: profile.id, date: dateKey, kind: "iftar" });
            if (!iftarClaim) {
              const iftarPayload = JSON.stringify({
                title: iftar.title, body: iftar.body, url: iftar.url, kind: "iftar",
              });
              for (const device of byProfile.get(profile.id) ?? []) {
                try {
                  await webpush.sendNotification(
                    { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
                    iftarPayload,
                  );
                  sent++;
                  await supabase.from("push_devices")
                    .update({ last_used_at: new Date().toISOString() }).eq("id", device.id);
                } catch (e) {
                  const status = (e as { statusCode?: number }).statusCode;
                  if (status === 404 || status === 410) {
                    await supabase.from("push_devices")
                      .update({ revoked_at: new Date().toISOString() }).eq("id", device.id);
                  }
                }
              }
            }
          }
        }
      } catch (e) {
        console.error(`sahur gagal profil ${profile.id}: ${(e as Error).message}`);
      }

      // ── Push Ringkasan Mingguan (Minggu 19:00–20:59 lokal) ──────────────
      // Hanya bila secret WEEKLY_PUSH=1 (sakelar tanpa redeploy). Sekali per minggu via dedup
      // reminder_log kind 'weekly'. Anti-spam di mesin core (2 minggu sepi → tak dikirim).
      // Bila terkirim, pengingat reguler di putaran ini dilewati (maks. 1 push per putaran).
      if (weeklyPushOn && !isKindMuted("weekly", muted) && isoWeekdayOf(dateKey) === WEEKLY_PUSH_WEEKDAY &&
          hour >= WEEKLY_PUSH_FROM_HOUR && hour < WEEKLY_PUSH_UNTIL_HOUR) {
        try {
          const lastMon = new Date(`${mondayOf(dateKey)}T12:00:00Z`);
          lastMon.setUTCDate(lastMon.getUTCDate() - 7);
          const fromIso = utcRangeForLocalDate(lastMon.toISOString().slice(0, 10), tz).startUtc.toISOString();
          const since = (table: string, col: string) =>
            supabase.from(table).select(col).eq("profile_id", profile.id)
              .is("deleted_at", null).gte(col, fromIso).lt(col, endIso);
          const [wh, ws, wm, wa, ww, wf, wc] = await Promise.all([
            since("hydration_logs", "logged_at"), since("sleep_logs", "sleep_start"),
            since("mood_logs", "logged_at"), since("activity_logs", "logged_at"),
            since("weight_logs", "logged_at"), since("food_logs", "logged_at"),
            supabase.from("habit_completions").select("date").eq("profile_id", profile.id).is("deleted_at", null),
          ]);
          const localDays = (res: { data: unknown }, col: string): string[] =>
            rows<Record<string, string>>(res).map((r) => localDateKey(new Date(r[col]!), tz));
          const completionDays = rows<{ date: string }>(wc).map((r) => r.date);
          const logDays = [
            ...localDays(wh, "logged_at"), ...localDays(ws, "sleep_start"), ...localDays(wm, "logged_at"),
            ...localDays(wa, "logged_at"), ...localDays(ww, "logged_at"), ...localDays(wf, "logged_at"),
            ...completionDays,
          ];
          const weekly = buildWeeklyPush(weeklyMetrics(logDays, completionDays, dateKey), { todayKey: dateKey, hour });
          if (weekly) {
            const { error: weeklyClaim } = await supabase.from("reminder_log")
              .insert({ profile_id: profile.id, date: dateKey, kind: "weekly" });
            if (!weeklyClaim) {
              const payload = JSON.stringify({ title: weekly.title, body: weekly.body, url: weekly.url, kind: weekly.kind });
              for (const device of byProfile.get(profile.id) ?? []) {
                try {
                  await webpush.sendNotification(
                    { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
                    payload,
                  );
                  sent++;
                  await supabase.from("push_devices")
                    .update({ last_used_at: new Date().toISOString() }).eq("id", device.id);
                } catch (e) {
                  const status = (e as { statusCode?: number }).statusCode;
                  if (status === 404 || status === 410) {
                    await supabase.from("push_devices")
                      .update({ revoked_at: new Date().toISOString() }).eq("id", device.id);
                  }
                }
              }
              continue; // maks. 1 push per putaran
            }
          }
        } catch (e) {
          console.error(`weekly gagal profil ${profile.id}: ${(e as Error).message}`);
        }
      }

      // Rentetan kebiasaan — diambil HANYA bila bisa memengaruhi pesan (jendela kebiasaan, ada jadwal,
      // belum ada yang selesai, 'habit' belum terkirim) → tak ada query tambahan di jam lain.
      const sentKinds = rows<{ kind: ReminderKind }>(alreadySent).map((r) => r.kind);
      let habitStreak = 0;
      if (hour >= 18 && hour < 22 && scheduled.length > 0 && done.size === 0 &&
          !sentKinds.includes("habit") && !isKindMuted("habit", muted)) {
        try {
          const { data: comp } = await supabase.from("habit_completions").select("date")
            .eq("profile_id", profile.id).is("deleted_at", null);
          habitStreak = dayStreak(((comp ?? []) as { date: string }[]).map((c) => c.date), dateKey);
        } catch (e) {
          console.error(`streak gagal profil ${profile.id}: ${(e as Error).message}`); // pesan biasa tetap jalan
        }
      }

      const reminder = buildReminder(context, {
        hour, alreadySentToday: sentKinds, habitStreak, mutedKinds: mutedKinds(muted), fasting: fastingToday,
      });
      if (!reminder) { skipped++; continue; }

      // klaim slot dedup LEBIH DULU: kalau baris sudah ada, profil ini dilewati
      const { error: claimErr } = await supabase
        .from("reminder_log")
        .insert({ profile_id: profile.id, date: dateKey, kind: reminder.kind });
      if (claimErr) { skipped++; continue; }

      const payload = JSON.stringify({
        title: reminder.title, body: reminder.body, url: reminder.url, kind: reminder.kind,
      });

      for (const device of byProfile.get(profile.id) ?? []) {
        try {
          await webpush.sendNotification(
            { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
            payload,
          );
          sent++;
          await supabase.from("push_devices")
            .update({ last_used_at: new Date().toISOString() }).eq("id", device.id);
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          // 404/410 = langganan mati permanen → jangan kirim lagi
          if (status === 404 || status === 410) {
            await supabase.from("push_devices")
              .update({ revoked_at: new Date().toISOString() }).eq("id", device.id);
          }
        }
      }
    } catch (e) {
      // hanya id profil di log — tidak pernah isi notifikasi/data kesehatan (§5.3)
      failures.push(profile.id);
      console.error(`send-reminders gagal untuk profil ${profile.id}: ${(e as Error).message}`);
    }
  }

  return json({ sent, skipped, failed: failures.length });
});
