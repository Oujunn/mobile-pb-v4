# Rencana & Laporan Pengujian End-to-End (Backend & IoT Integration)

| Metadata | Keterangan |
|---|---|
| **Dokumen** | `docs/e2e-test-plan-backend-iot.md` |
| **Penanggung Jawab** | Sherinre — Lead IoT & Backend Integration Engineer |
| **Tanggal Penyusunan** | 31 Desember 2026 |
| **Jadwal Pengujian Lapangan** | Integrasi Frontend (7–8 Jan 2027) & Uji End-to-End Fisik bersama Anggota 4 (8–11 Jan 2027) |
| **Prinsip Pelaporan (Bagian 8.1)** | **Memisahkan secara tegas hasil pengujian simulasi (terverifikasi) dari pengujian fisik & dashboard terintegrasi (belum diuji).** |

---

## BAGIAN 1 — Hasil Uji Simulasi & Otomatis Backend (TERVERIFIKASI — 31 Desember 2026)

Seluruh hasil pada Bagian 1 ini merupakan **pengujian simulasi terisolasi pada Firebase Local Emulator Suite (`demo-panicbttn2`) dan unit test lokal** — **bukan** klaim pengujian lapangan perangkat fisik `PB_prototyp` maupun integrasi dashboard Anggota 3.

### 1.1 Ringkasan Suite Pengujian Otomatis (`31/31` Lulus)

| Suite Uji | Perintah Eksekusi (di `functions/`) | Total Uji | Lulus | Gagal | Keterangan |
|---|---|---:|---:|---:|---|
| **Unit, Security, Logging & Contract Tests** | `npm test` | 24 | **24** | 0 | `haversine`, `validators`, `incidentProcessor`, `securityLogging`, `contract.verification` (178 ms) |
| **Cloud Functions E2E (RTDB + Functions Emulator)** | `npm run test:emulator` | 4 | **4** | 0 | `PB_prototyp` matched, Mobile dual-write deduplikasi, Web `no_match`, `PB001` `invalid_location` |
| **Spark Plan Local Bridge E2E (RTDB Emulator Only)** | `npm run test:bridge` | 2 | **2** | 0 | Membuktikan `local-bridge.js` menghasilkan output & deduplikasi 100% identik tanpa Cloud Functions/Blaze |
| **Latency Benchmark (10 Insiden Campuran)** | `npm run test:latency` | 1 | **1** | 0 | 10/10 insiden sukses 100% |
| **Total Terverifikasi (Simulasi)** | — | **31** | **31** | **0** | **Pass Rate 100%** |

### 1.2 Metrik Latensi End-to-End pada Firebase Emulator (`10` Insiden Campuran)

Diukur dari waktu penulisan node `public_panics/{reportId}` hingga hasil `incident_cctv_matches/{reportId}` terbaca kembali di RTDB Emulator:

| Metrik | Nilai Terukur | Keterangan |
|---|---:|---|
| **Jumlah Insiden Uji** | `10` | Kombinasi event `mobile` & `web` (`matched` dan `no_match`) |
| **Latensi Minimum (`min`)** | **`51` ms** | Eksekusi *warm* (waktu internal fungsi 7–10 ms) |
| **Latensi Median (`p50`)** | **`54` ms** | Sangat responsif untuk respons darurat realtime |
| **Latensi P95 / Maksimum (`p95`/`max`)** | **`2.479` ms** | Terjadi hanya pada *cold start* insiden pertama |
| **Rata-rata (`avg`)** | **`296` ms** | Termasuk 1× *cold start* |

### 1.3 Verifikasi Tambahan Media Relay & Dataset CCTV Asli (Simulasi Terkendali)
- **Dataset CCTV Asli Lokal (`CCTV_SOURCE_MODE=real_local`, di-`.gitignore`):** Terverifikasi pada Emulator mencocokkan `PB_prototyp` ke `CCTV001` (`Jogokariyan Selatan`, jarak `55.18` m, `is_dummy: false`, `protocol: "RTMP"`).
- **MediaMTX + FFmpeg Relay (`media-relay/`):** Terverifikasi menarik stream live `CCTV003` (`Gondomanan`, `1280×720 @ 25 fps`, H.264 `avc1.4d001f`) ke endpoint HLS `:8888` (`HTTP 200`, CORS aktif) dan WebRTC `:8889` (`HTTP 200`). *(Catatan: `CCTV001` & `CCTV002` sempat offline sementara pada server ATCS saat uji 30 Des.)*

---

## BAGIAN 2 — Protokol Uji Integrasi Backend ↔ Frontend (Target: 7–8 Januari 2027)

> **Status:** `[BELUM DIUJI — MENUNGGU PR INTEGRASI ANGGOTA 3 DI feat/cctv-integration]`

### 2.1 Langkah Cepat Menyiapkan Data Uji Terintegrasi (1 Perintah)
Setelah Anggota 3 menggabungkan perubahan dashboard ke `feat/cctv-integration`:
```bash
# Terminal 1 (folder functions/)
npm run emulator:start

# Terminal 2 (folder functions/) — otomatis membuat skenario matched, no_match, dan invalid_location
npm run emulator:seed:demo
```

### 2.2 Lembar Ceklis Verifikasi Integrasi (Diisi pada 7–8 Januari 2027)

| ID Uji | Skenario Integrasi Backend ↔ Dashboard (Anggota 3) | Node / ID Uji | Hasil Diharapkan | Status Uji | Catatan / Bukti |
|---|---|---|---|---|---|
| **INT-01** | Laporan Mobile `matched` tampil di Dashboard & Leaflet | `-DEMO_MOBILE_MATCHED` | Badge hijau, 3 marker CCTV + lingkaran 500 m, badge `Simulasi` | `[ ] Belum` | — |
| **INT-02** | Kejadian Hardware `PB_prototyp` `matched` tampil di Dashboard | `hw_TESTER_PB_prototyp_*` | Sumber *Tombol Fisik IoT*, 3 CCTV online (`CCTV004` tidak muncul) | `[ ] Belum` | — |
| **INT-03** | Laporan Web `no_match` ditangani tanpa error JS | `-DEMO_WEB_NOMATCH` | Pesan *"Tidak ada CCTV online dalam radius 500 m"* | `[ ] Belum` | — |
| **INT-04** | Perangkat tanpa koordinat `invalid_location` | `hw_TESTER_PB001_*` | Badge peringatan lokasi tidak valid, tidak ada marker error | `[ ] Belum` | — |
| **INT-05** | Verifikasi DevTools Network (isolasi pengujian) | Emulator UI `:4000` | Traffic pengujian hanya ke `127.0.0.1:9000` (tidak menyentuh produksi) | `[ ] Belum` | — |

---

## BAGIAN 3 — Protokol Uji End-to-End Lapangan Bersama Anggota 4 (Target: 8–11 Januari 2027)

> **Status:** `[BELUM DIUJI — MENUNGGU SESI PENGUJIAN PERANGKAT FISIK BERSAMA ANGGOTA 4]`

### 3.1 Prasyarat Sebelum Uji Lapangan
1. Koordinat pemasangan aktual perangkat fisik `PB_prototyp` sudah didokumentasikan oleh Anggota 4 dan tersimpan pada `panicChannels/TESTER/PB_prototyp`.
2. Keputusan lingkungan uji sudah disepakati (Firebase Emulator / Staging / atau `local-bridge.js` dengan izin tertulis untuk uji terkontrol di `panicbttn2` Spark Plan).
3. Jalur alarm eksisting (**ESP8266 Receiver → OLED & Buzzer**) dipantau secara paralel untuk memastikan integrasi CCTV **tidak menunda atau mengganggu** bunyi alarm.

### 3.2 Lembar Pencatatan Uji End-to-End Fisik & Gangguan (Diisi pada 8–11 Januari 2027)

| ID Uji | Skenario Pengujian Bersama Anggota 4 | Langkah Eksekusi | Kriteria Lulus | Latensi Terukur (ms) | Status |
|---|---|---|---|---:|---|
| **E2E-01** | **Aktivasi Tombol Fisik `PB_prototyp` Nyata** | Anggota 4 menekan tombol fisik `PB_prototyp` (`active: false -> true`, `assigned_panic_id: ""`) | Buzzer/OLED posko berbunyi normal + `incident_cctv_matches/hw_*` tercipta otomatis (`matched`) + tampil di Dashboard | `___ ms` | `[ ] Belum` |
| **E2E-02** | **Reset & Tekan Ulang Tombol Fisik** | Reset `active: false`, tunggu 15 dtk, tekan tombol fisik lagi | Reset di-skip (`channel_update_skipped`); penekanan kedua membuat `incident_id` baru tanpa menimpa riwayat lama | `___ ms` | `[ ] Belum` |
| **E2E-03** | **Aktivasi via Aplikasi Mobile/Web (Uji Deduplikasi)** | Tekan Panic di Mobile/Web dengan perangkat terpasang | Tercipta **tepat 1** node `incident_cctv_matches/{reportId}` (trigger `panicChannels` ter-skip oleh guard `assigned_panic_id`) | `___ ms` | `[ ] Belum` |
| **E2E-04** | **Uji Gangguan Konektivitas & Pemulihan (`local-bridge.js`)** | Putuskan sementara internet/WiFi saat bridge berjalan, lalu sambungkan kembali | Bridge mencatat `bridge_poll_retry` dengan *exponential backoff* tanpa crash, lalu mencatat `bridge_recovered` dan memproses event berikutnya normal | `___ ms` | `[ ] Belum` |
| **E2E-05** | **Uji Kegagalan Sumber Data CCTV (`error` Resilience)** | Simulasikan sumber katalog CCTV gagal dibaca saat tombol ditekan | Output menulis `cctv_status: "error"` secara aman; buzzer posko dan pencatatan laporan utama tetap berjalan 100% normal | `___ ms` | `[ ] Belum` |
| **E2E-06** | **Uji Kamera Asli + Live Player (Opsional bila izin & kamera online)** | Aktifkan `CCTV_SOURCE_MODE=real_local` + MediaMTX relay, tekan tombol di sekitar lokasi kamera | `incident_cctv_matches` menampilkan `is_dummy: false`, `protocol: "HLS"`, dan video live tampil di browser | `___ ms` | `[ ] Belum` |

### 3.3 Bukti yang Wajib Dikumpulkan pada 8–11 Januari 2027
- [ ] Log terstruktur JSON dari `Cloud Functions` / `local-bridge.js` (memastikan bebas PII & bebas URL RTMP mentah).
- [ ] Screenshot node `incident_cctv_matches` pada Firebase Console/Emulator hasil penekanan fisik `PB_prototyp`.
- [ ] Screenshot tampilan marker kejadian + CCTV terdekat + radius di Dashboard (bersama Anggota 3).
- [ ] Foto sesi pengujian perangkat fisik `PB_prototyp` bersama Anggota 4.
