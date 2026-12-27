# Checklist Rilis — Fase 9 (Persiapan Ramadan 2027)

Owner: Firman. Fitur musiman — **aktif hanya saat Mode Ramadan menyala (~Feb 2027)** & inert di luar
musim. Rilis = **lewati gerbang (imsakiyah + isbat)** → **deploy `send-reminders`** → **nyalakan flag
musiman + redeploy**.

> **Keputusan Firman 27 Des 2026: Paket Ramadan 2027 dirilis GRATIS.** Tanpa checkout, waitlist diakhiri,
> `NEXT_PUBLIC_FEATURE_PAYWALL` tetap **OFF**. Perkiraan Ramadan: **8 Feb – 9 Mar 2027** (final = isbat).

Prinsip CONTEXT §4 + gerbang keislaman/medis Fase 3 §10 tetap.

## 1. Ringkasan

| Item | Flag | Backend perlu | Gerbang | Status |
|---|---|---|---|---|
| **Mode Ramadan inti** (Fase 3) | `NEXT_PUBLIC_FEATURE_RAMADAN` (+`_MEDICATION`) | migrasi 0013–0015 ✅ push · `send-reminders` deploy (lihat RW-5) | §10 Kemenag+medis ✅ (ulang verif imsakiyah 2027 → RW-3) | siap, musiman |
| **RW-1 Ramadan Wrapped** | `NEXT_PUBLIC_FEATURE_RAMADAN_WRAPPED` | — | — | nyalakan saat musim |
| **RW-2 Readiness pra-Ramadan** | `NEXT_PUBLIC_FEATURE_RAMADAN_READINESS` | — | — | nyalakan pra-musim |
| **RW-3 Verifikasi imsakiyah 2027** | — (bukan fitur; gerbang) | — | **WAJIB**: diff app vs Kemenag ±2mnt + tanggal final isbat | **alat siap; verif = Firman** |
| **RW-4a Validasi minat (waitlist)** | `NEXT_PUBLIC_FEATURE_PAKET_INTEREST` | migrasi 0028 ✅ push | — | **SELESAI** — diputuskan gratis; **matikan flag** |
| **Wrapped kartu gambar** (manfaat Paket #1) | `NEXT_PUBLIC_FEATURE_WRAPPED_SHARE` (butuh `_RAMADAN_WRAPPED`) | — (dibuat di perangkat) | — | siap, **gratis** |
| **Laporan Puasa untuk dokter** (manfaat Paket #2) | `NEXT_PUBLIC_FEATURE_FASTING_REPORT` (butuh `_RAMADAN`) | — (on-device, cetak/PDF) | review medis teks disclaimer | siap, **gratis** setelah review |
| **Menu sahur & berbuka** (manfaat Paket #3) | `NEXT_PUBLIC_FEATURE_RAMADAN_MENU` (butuh `_RAMADAN`) | — | review ahli gizi atas aturan piring & tips | siap, **gratis** setelah review |
| **RW-4c Fondasi hak akses** | `NEXT_PUBLIC_FEATURE_PAYWALL` (**tetap OFF**) | migrasi 0029 ✅ push · `ai-gateway` ✅ deploy | — | tak dipakai musim ini |
| **RW-4b–d Pembayaran** | — | — | — | **tidak dikerjakan** untuk 2027 (dirilis gratis) |
| **RW-5 Pengingat berbuka/iftar** | (ikut `_RAMADAN`) | migrasi 0027 ✅ push · **deploy ulang `send-reminders`** (perbaikan 27 Des) | — | tinggal deploy |

## 2. Gerbang (lewati SEBELUM nyala)

- [ ] **RW-3 imsakiyah 2027**: ambil jadwal resmi Kemenag → diff vs tabel app (`docs/imsakiyah-2027-verifikasi.md`) pakai `compareImsakiyah` → **semua ≤ ±2 menit** (`allWithin`). Bila meleset, tinjau `time_correction`/metode.
- [ ] **Tanggal final (sidang isbat)**: perbarui `ramadanStart/ramadanEnd` setelah isbat (perkiraan 8 Feb – 9 Mar 2027). Ulangi diff imsakiyah dgn tanggal final.
- [x] Gerbang Fase 3 §10 (Kemenag + review medis/keislaman) sudah LEWAT untuk engine inti.

## 3. Backend (jalankan yang relevan)

- [x] Migrasi 0027–0031 sudah di-push; secret VAPID + cron sudah ada.
- [ ] **Deploy ulang fungsi pengingat** (WAJIB sebelum Ramadan; tak ada migrasi baru):
  ```bash
  npx supabase@2.117.0 functions deploy send-reminders --project-ref bawdoynqbwnxihnbgxfc
  ```
  Perbaikan yang dibawa: pengguna Mode Ramadan yang tak menandai puasa tiap hari tetap diingatkan;
  jendela berbuka 60 menit (30 menit membuat Surabaya, Medan, Denpasar, Jayapura tak pernah kena cron
  per jam); tak ada ajakan minum di siang hari puasa.

## 4. Nyalakan flag di Vercel (Production) + redeploy

Set `=1`, lalu **redeploy** (flag build-time). Semua gratis, `_PAYWALL` jangan dinyalakan.

- [ ] `NEXT_PUBLIC_FEATURE_PAKET_INTEREST=0` (waitlist & harga hilang dari Beranda)
- [ ] `NEXT_PUBLIC_FEATURE_RAMADAN=1` (+ `NEXT_PUBLIC_FEATURE_MEDICATION=1` bila dipakai)
- [ ] `NEXT_PUBLIC_FEATURE_RAMADAN_READINESS=1` (pra-musim: countdown + checklist)
- [ ] `NEXT_PUBLIC_FEATURE_RAMADAN_WRAPPED=1` (recap; tampil saat ada data puasa dalam rentang)
- [ ] `NEXT_PUBLIC_FEATURE_RAMADAN_MENU=1` (Menu sahur & berbuka — muncul hanya dalam rentang Ramadan; **setelah review ahli gizi**)
- [ ] `NEXT_PUBLIC_FEATURE_FASTING_REPORT=1` (Laporan Puasa untuk dokter — muncul sejak hari pertama Ramadan; **setelah review medis disclaimer**)
- [ ] `NEXT_PUBLIC_FEATURE_WRAPPED_SHARE=1` (tombol "Buat kartu untuk dibagikan" — butuh `_RAMADAN_WRAPPED`)

> Catatan: RW-5 (iftar) ikut Mode Ramadan — tak ada flag web terpisah; aktif setelah
> fungsi di-deploy + pengguna mengaktifkan Ramadan & set lokasi.

## 5. Smoke test (musim)

- [ ] **Readiness**: aktifkan Ramadan dgn tanggal masa depan + set lokasi → kartu "🌙 Menuju Ramadan"
      muncul (H-N + checklist; item jadi ✅ saat lokasi/medis/obat dilengkapi).
- [ ] **Imsakiyah**: saat hari puasa, kartu imsakiyah menampilkan imsak/subuh/maghrib sesuai verif §2.
- [ ] **Pengingat**: `send-reminders` kirim **sahur** (pra-imsak) & **berbuka** (pra-maghrib) sekali/hari;
      cek `reminder_log` berisi kind `sahur` & `iftar`; push diterima di perangkat uji.
- [ ] **Wrapped**: setelah beberapa hari (atau akhir Ramadan), kartu "🌙 Ramadan Wrapped" menampilkan
      hari puasa/rentetan/% sesuai data; non-menghakimi.
- [ ] **"Apa Baru"**: entri Ramadan (Menuju Ramadan · Menu Sahur & Berbuka · Laporan Puasa · Ramadan
      Wrapped) **muncul otomatis** untuk flag musiman yang menyala — tak perlu ubah kode. Entri lama
      tak ikut muncul ulang (pelacakan per entri, `@arta/core` whats-new). Ubah teks di `WhatsNewCard.tsx`
      bila perlu. Entri "Paket Ramadan gratis" muncul setelah flag waitlist dimatikan.
- [ ] Tanpa error konsol.

## 6. Rollback

- Fitur ber-flag (Wrapped/Readiness): set `=0` + redeploy → hilang, regresi nol.
- Pengingat iftar: tak ada flag web; bila perlu dimatikan, redeploy `send-reminders` versi tanpa blok
  iftar (atau nonaktifkan Mode Ramadan). Data `reminder_log` aman.
- Mode Ramadan: `NEXT_PUBLIC_FEATURE_RAMADAN=0` + redeploy → seluruh pengalaman puasa nonaktif.

## 7. Follow-up (tersandera = Firman)

- Pembayaran Paket Ramadan: ditinjau lagi setelah musim 2027. Fondasi hak akses tetap ada di kode.
- Kuota ArtaBot tetap 5 pertanyaan/hari untuk semua (manfaat #4 waitlist, "kuota lebih besar", tidak ikut gratis kecuali diputuskan lain).

Referensi: `docs/roadmap-fase9.md`, `docs/release-checklist-ramadan.md` (rilis Mode Ramadan Fase 3),
`docs/imsakiyah-2027-verifikasi.md` (gerbang RW-3).
