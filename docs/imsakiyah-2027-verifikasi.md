# Verifikasi Imsakiyah Ramadan 2027 (Fase 9 · RW-3 · GERBANG)

Owner: Firman. **Gerbang Fase 3 §10**: imsak/subuh/maghrib app harus cocok dengan jadwal **resmi
Kemenag** dalam **±2 menit** sebelum Mode Ramadan dinyalakan untuk musim 2027. Dokumen ini berisi
**sisi-app** (dihasilkan engine `computePrayerTimes`, metode `KEMENAG_PARAMS`) + cara men-diff.

> ⚠️ **Tanggal Ramadan 2027 masih PERKIRAAN astronomis** (**8 Feb – 9 Mar 2027**, 30 hari). Final menunggu
> **sidang isbat** Kemenag. Perbarui tanggal di bawah setelah isbat, lalu ulangi verifikasi.
>
> *Koreksi 27 Des 2026: versi awal dokumen ini salah menulis 18 Feb – 19 Mar. Tabel sudah dihitung ulang.*

## 1. Jadwal app (perkiraan 2027) — imsak · subuh · maghrib

Sampel 3 tanggal (awal · tengah · akhir) × 7 kota (3 zona waktu). Waktu lokal zona masing-masing.

| Kota (zona) | Tanggal | Imsak | Subuh | Maghrib |
|---|---|---|---|---|
| Jakarta (WIB) | 2027-02-08 | 04:26 | 04:36 | 18:17 |
| Jakarta (WIB) | 2027-02-23 | 04:30 | 04:40 | 18:14 |
| Jakarta (WIB) | 2027-03-09 | 04:30 | 04:40 | 18:09 |
| Bandung (WIB) | 2027-02-08 | 04:22 | 04:32 | 18:15 |
| Bandung (WIB) | 2027-02-23 | 04:26 | 04:36 | 18:11 |
| Bandung (WIB) | 2027-03-09 | 04:27 | 04:37 | 18:06 |
| Surabaya (WIB) | 2027-02-08 | 04:01 | 04:11 | 17:54 |
| Surabaya (WIB) | 2027-02-23 | 04:05 | 04:15 | 17:51 |
| Surabaya (WIB) | 2027-03-09 | 04:06 | 04:16 | 17:45 |
| Medan (WIB) | 2027-02-08 | 05:10 | 05:20 | 18:39 |
| Medan (WIB) | 2027-02-23 | 05:10 | 05:20 | 18:40 |
| Medan (WIB) | 2027-03-09 | 05:07 | 05:17 | 18:38 |
| Makassar (WITA) | 2027-02-08 | 04:37 | 04:47 | 18:25 |
| Makassar (WITA) | 2027-02-23 | 04:40 | 04:50 | 18:23 |
| Makassar (WITA) | 2027-03-09 | 04:41 | 04:51 | 18:18 |
| Denpasar (WITA) | 2027-02-08 | 04:49 | 04:59 | 18:46 |
| Denpasar (WITA) | 2027-02-23 | 04:54 | 05:04 | 18:42 |
| Denpasar (WITA) | 2027-03-09 | 04:56 | 05:06 | 18:36 |
| Jayapura (WIT) | 2027-02-08 | 04:15 | 04:25 | 17:58 |
| Jayapura (WIT) | 2027-02-23 | 04:17 | 04:27 | 17:56 |
| Jayapura (WIT) | 2027-03-09 | 04:17 | 04:27 | 17:52 |

*(Imsak = subuh − 10 menit, sesuai konvensi Kemenag. Angka dari engine yang sudah lolos gerbang
Fase 3 §10; dihitung ulang untuk tanggal 2027.)*

## 2. Cara verifikasi (±2 menit)

1. Ambil jadwal **resmi Kemenag 2027** untuk kota-kota di atas (bimasislam.kemenag.go.id / aplikasi
   resmi), tanggal yang sama (setelah isbat gunakan tanggal final).
2. Bandingkan per baris imsak/subuh/maghrib. Gerbang **LULUS** bila semua selisih **≤ ±2 menit**.
3. Untuk pengecekan terotomasi, pakai engine pembanding `@arta/core`:

```ts
import { compareImsakiyah, parseHHMM } from "@arta/core";

// isi refMinutes dari jadwal Kemenag (tempel "HH:MM" → parseHHMM)
// (angka refMinutes di bawah hanya CONTOH format)
const result = compareImsakiyah([
  { label: "Jakarta 2027-02-08 imsak",   appMinutes: parseHHMM("04:26")!, refMinutes: parseHHMM("04:27")! },
  { label: "Jakarta 2027-02-08 maghrib", appMinutes: parseHHMM("18:17")!, refMinutes: parseHHMM("18:17")! },
  // … baris lain
]);
console.log(result.allWithin, result.maxAbsDelta, result.mismatches);
```

`allWithin === true` → gerbang lolos. Bila ada mismatch, tiap baris `withinTolerance:false` + `deltaMin`
menunjukkan kota/tanggal yang meleset → tinjau koreksi waktu (`timeCorrection` per lokasi) atau metode.

## 3. Setelah lulus

- Konfirmasi tanggal final (isbat) di `fasting_settings` / kartu setup.
- Pastikan `NEXT_PUBLIC_FEATURE_RAMADAN` menyala (per 27 Des 2026 tampak sudah nyala di prod) (+ `_MEDICATION`, `_RAMADAN_WRAPPED`, `_RAMADAN_READINESS`)
  di Vercel + redeploy (musiman). Lihat `docs/release-checklist-ramadan.md`.

Referensi: `packages/core/fasting/prayer-times.ts` (engine), `fasting/imsakiyah-verify.ts` (pembanding),
`docs/roadmap-fase9.md`, `docs/release-checklist-ramadan.md`.
