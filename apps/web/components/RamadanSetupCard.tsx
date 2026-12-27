"use client";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useToast } from "@arta/design-system";
import { ramadanEstimate, isPlausibleRamadanRange, addDaysKey } from "@arta/core";
import { getFastingSettings, enableRamadan, disableRamadan, ramadanProgress, ramadanRange } from "@/lib/fasting";
import { todayKey } from "@/lib/habits";

/**
 * Aktivasi Mode Ramadan (addendum-ramadan §3.1) + progres puasa (§7).
 * Tanggal DIKONFIRMASI user (sidang isbat — aplikasi tak sok tahu, §4). Saat
 * aktif, seluruh engine hari itu default puasa & menampilkan "X/Y hari puasa"
 * sebagai pencapaian (hari not_fasting transparan, bukan kecacatan).
 *
 * Nilai awal = perkiraan Ramadan berikutnya (@arta/core ramadanEstimate), BUKAN hari ini. Rentang
 * yang jelas bukan Ramadan ditolak; yang telanjur tersimpan dari versi lama diminta diperbarui.
 */

const tanggal = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" });

/** Kartu "aktif" bertahan sampai ini setelah Ramadan usai, lalu menawarkan Ramadan berikutnya. */
const KEEP_AFTER_END_DAYS = 30;

export function RamadanSetupCard() {
  const { show } = useToast();
  const settings = useLiveQuery(() => getFastingSettings(), []);
  const progress = useLiveQuery(() => ramadanProgress(), []);
  // null = belum diubah pengguna → pakai nilai awal di bawah
  const [startEdit, setStart] = useState<string | null>(null);
  const [endEdit, setEnd] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  if (!settings) return null;

  const today = todayKey();
  const saved = ramadanRange(settings);
  const active = settings.ramadanEnabled && saved != null && today <= addDaysKey(saved.end, KEEP_AFTER_END_DAYS);
  const wrongDates = settings.ramadanEnabled && saved == null;
  const estimate = ramadanEstimate(today);
  const initial = saved && today <= saved.end ? saved : estimate;
  const start = startEdit ?? initial.start;
  const end = endEdit ?? initial.end;

  // Harus SEBELUM return di bawah: tombol Nonaktifkan memakainya (dulu di bawah → ReferenceError).
  const disable = async () => { await disableRamadan(); show({ message: "Mode Ramadan dinonaktifkan" }); };

  if (active && !editing) {
    return (
      <div style={card}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <p style={{ fontSize: 13, fontWeight: 700, color: "var(--ah-text-primary)" }}>🌙 Mode Ramadan aktif</p>
          <div style={{ display: "flex", gap: 6 }}>
            {today <= saved.end && <button onClick={() => setEditing(true)} style={ghost}>Ubah tanggal</button>}
            <button onClick={() => void disable()} style={ghost}>Nonaktifkan</button>
          </div>
        </div>
        {progress && progress.elapsed > 0 && (
          <p style={{ fontSize: 20, fontWeight: 800, color: "var(--ah-text-primary)", fontVariantNumeric: "tabular-nums" }}>
            🔥 {progress.fasted}/{progress.elapsed} <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ah-text-secondary)" }}>hari puasa</span>
          </p>
        )}
        <p style={{ fontSize: 11, color: "var(--ah-text-tertiary)" }}>{tanggal(saved.start)} – {tanggal(saved.end)}</p>
      </div>
    );
  }

  const activate = async () => {
    if (end < start) { show({ variant: "info", message: "Tanggal selesai harus setelah mulai." }); return; }
    if (!isPlausibleRamadanRange(start, end)) {
      show({ variant: "info", message: `Tanggal terlalu jauh dari perkiraan Ramadan (${tanggal(estimate.start)} – ${tanggal(estimate.end)}).` });
      return;
    }
    await enableRamadan(start, end);
    setStart(null); setEnd(null); setEditing(false);
    show({ message: active ? "Tanggal Ramadan diperbarui 🌙" : "Mode Ramadan aktif 🌙" });
  };

  return (
    <div style={card}>
      <p style={{ fontSize: 13, fontWeight: 700, color: "var(--ah-text-primary)" }}>🌙 {editing ? "Ubah tanggal Ramadan" : "Ramadan sebentar lagi"}</p>
      <p style={{ fontSize: 12, color: "var(--ah-text-secondary)", lineHeight: 1.5 }}>
        {wrongDates
          ? "Tanggal yang tersimpan tidak cocok dengan Ramadan. Periksa tanggal di bawah, lalu aktifkan lagi."
          : "Siapkan mode puasa? Seluruh pengingat & skor akan menyesuaikan konteks puasa."}
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label style={label}>Mulai
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} style={input} />
        </label>
        <label style={label}>Selesai
          <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} style={input} />
        </label>
      </div>
      <button onClick={() => void activate()} style={primary}>{editing ? "Simpan tanggal" : "Aktifkan Mode Ramadan"}</button>
      {editing && <button onClick={() => { setStart(null); setEnd(null); setEditing(false); }} style={ghost}>Batal</button>}
      <p style={{ fontSize: 10, color: "var(--ah-text-tertiary)", lineHeight: 1.5 }}>
        Tanggal ini perkiraan — sesuaikan setelah sidang isbat. Bisa diubah kapan saja.
      </p>
    </div>
  );
}

const card: React.CSSProperties = {
  background: "linear-gradient(135deg, rgba(139,92,246,0.14), rgba(34,211,238,0.10))",
  border: "1px solid var(--ah-border)", borderRadius: "var(--ah-r-card)",
  padding: 14, display: "flex", flexDirection: "column", gap: 10,
};
const label: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 6, fontSize: 12, fontWeight: 600, color: "var(--ah-text-secondary)" };
const input: React.CSSProperties = {
  minHeight: 44, borderRadius: "var(--ah-r-inner)", border: "1px solid var(--ah-border)",
  background: "var(--ah-surface-1)", color: "var(--ah-text-primary)", padding: "0 12px", fontSize: 14,
};
const primary: React.CSSProperties = {
  minHeight: 44, borderRadius: "var(--ah-r-full)", border: "none",
  background: "var(--ah-gradient-cta)", color: "#fff", fontSize: 13, fontWeight: 700, cursor: "pointer",
};
const ghost: React.CSSProperties = {
  minHeight: 30, padding: "0 12px", borderRadius: "var(--ah-r-full)", border: "1px solid var(--ah-border)",
  background: "transparent", color: "var(--ah-text-secondary)", fontSize: 12, fontWeight: 600, cursor: "pointer",
};
