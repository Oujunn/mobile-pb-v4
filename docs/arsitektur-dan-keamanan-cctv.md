# Dokumentasi Evaluasi Arsitektur, Topologi & Keamanan Integrasi IoT Panic Button — CCTV Publik

| Metadata | Keterangan |
|---|---|
| **Dokumen** | `docs/arsitektur-dan-keamanan-cctv.md` |
| **Penyusun** | Sherinre — Lead IoT & Backend Integration Engineer |
| **Tanggal** | 31 Desember 2026 |
| **Cakupan** | Evaluasi Arsitektur *As-Is* vs *To-Be*, Topologi Jaringan, Strategi Spark Plan, Media Relay Lintas OS, dan Analisis Keamanan |
| **Referensi** | `docs/cctv-data-contract.md`, `database.rules.proposed.json`, `docs/e2e-test-plan-backend-iot.md` |

---

## 1. Evaluasi Arsitektur *As-Is* (Existing)

Pada sistem Panic Button existing (`mobile-pb-v4`), alur komunikasi berjalan sebagai berikut:

1. **Perangkat Input:**
   - **Perangkat Fisik (`ESP8266 NodeMCU`):** Terhubung WiFi dan menulis langsung perubahan status `active: true` + `last_update` ke `panicChannels/{zone}/{deviceKey}` pada **Firebase Realtime Database DB2** (`panicbttn2`).
   - **Aplikasi Mobile (`React Native + Expo`) & Web (`Laravel`):** Menulis laporan kejadian lengkap ke `public_panics/{report_id}` (termasuk GPS pengguna), kemudian segera mengaktifkan perangkat terkait pada `panicChannels/{zone}/{deviceKey}` dengan mengisi `assigned_panic_id: "{report_id}"`.
2. **Perangkat Posko (*IoT Receiver*):**
   - `ESP8266 Receiver` memantau `panicChannels` untuk menyalakan **OLED** dan **Buzzer/Speaker** secara realtime.
3. **Dashboard Monitoring (`Laravel` + Firebase JS SDK v12):**
   - Dashboard Admin (`public/js/dashboard.js`, `recap-public.js`) dan Petugas (`public/js/petugas/dashboard.js`) membaca `panicChannels` dan `public_panics` secara realtime.

### Kelemahan / Celah Arsitektur *As-Is* terhadap Kebutuhan Integrasi CCTV
- Belum ada layanan backend otomatis yang mengaitkan lokasi kejadian Panic Button dengan titik kamera CCTV publik terdekat.
- Penulisan ganda oleh aplikasi Mobile/Web (`public_panics` + `panicChannels`) berisiko memicu duplikasi proses apabila trigger backend tidak dilengkapi mekanisme deduplikasi.
- Pada `panicChannels/TESTER` existing, baru perangkat `PB_prototyp` yang memiliki koordinat (`latitude`, `longitude`, `online`), sedangkan `PB001` dan `PB002` belum memiliki koordinat terdaftar.
- Stream kamera ATCS publik asli menggunakan protokol `RTMP` (`rtmp://...`) yang tidak dapat diputar langsung pada browser web modern (Chrome/Edge/Firefox/Safari/Android/iOS).

---

## 2. Rancangan Arsitektur *To-Be* & Topologi Jaringan

Pengembangan dilakukan secara **non-destruktif** (*additive-only*) sehingga jalur alarm kritikal existing (`ESP8266` → `panicChannels` → `ESP8266 Receiver` OLED/Buzzer) **sama sekali tidak diubah dan tidak terhambat**.

### Komponen Tambahan pada Arsitektur *To-Be*

1. **Event Trigger & Matching Engine (`functions/src/`):**
   - `onPublicPanicCreated` (`/public_panics/{reportId}`) → menangani event `mobile`/`web` memakai GPS laporan (`incident_id = {reportId}`).
   - `onPanicChannelUpdated` (`/panicChannels/{zone}/{deviceKey}`) → hanya memproses transisi `active: false -> true` ketika **`assigned_panic_id` kosong** (deduplikasi murni untuk tombol fisik `hardware`, `incident_id = hw_{zone}_{deviceKey}_{timestamp}`).
   - **Core Engine:** `validators.js` (validasi WGS84 & tolak `(0,0)`), `cctvProvider.js` (adaptor katalog CCTV multi-mode + proxy rewrite URL), `haversine.js` (jarak lingkaran besar $R = 6{,}371{,}000\text{ m}$, filter `status === "online"`, radius default `500` m, urutan menaik, batas `MAX_MATCHED_CCTV = 5`), dan `incidentProcessor.js` (4 status eksplisit: `matched`, `no_match`, `invalid_location`, `error`).
2. **Isolasi Node Output (`incident_cctv_matches/{incident_id}`):**
   - Disimpan sebagai node baru terpisah di level root RTDB DB2 (sejajar dengan `panicChannels` dan `public_panics`) sehingga firmware `ESP8266` tidak terbebani payload besar dan kegagalan layanan CCTV tidak memengaruhi alarm darurat.
   - Penulisan memakai `event.data.ref.root` / `event.data.after.ref.root` sehingga otomatis mengikuti instance RTDB pemicu (baik Emulator lokal maupun regional `asia-southeast1`).
3. **Strategi Kompatibilitas Firebase Spark Plan (`functions/scripts/local-bridge.js`):**
   - Karena proyek Firebase `panicbttn2` masih berada pada **Spark Plan (gratis)** yang belum mendukung deployment Cloud Functions ke cloud, disediakan worker ringan `local-bridge.js` yang menjalankan **modul inti yang 100% identik** (`shouldProcessChannelUpdate`, `buildHardwareIncident`, `buildAppIncident`, `processIncident`).
   - Kode Cloud Functions v2 (`functions/src/index.js`) tetap dipelihara siap deploy (region otomatis `asia-southeast1` di cloud, default emulator saat `FUNCTIONS_EMULATOR === "true"`) apabila proyek di-upgrade ke Blaze Plan.
4. **Media Relay Lintas Platform (`media-relay/` — MediaMTX + FFmpeg):**
   - Mengatasi keterbatasan browser terhadap protokol `RTMP` dan keunikan server Wowza (`NetStream.Play.StreamNotFound` pada native client) menggunakan **MediaMTX + FFmpeg (`-c:v copy`, tanpa transcode CPU)** dalam mode *on-demand* (`runOnDemand`, otomatis berhenti 30 detik setelah tidak ditonton).
   - Menyajikan output universal **HLS (`.m3u8`, port `8888`)** untuk `<video>` + `hls.js` / Safari native dan **WebRTC (port `8889`)** untuk latensi < 1 detik, lengkap dengan `docker-compose.yml` (`bluenviron/mediamtx:latest-ffmpeg`) agar berjalan lintas OS (Linux VPS, macOS, Windows).

---

## 3. Analisis & Pengendalian Keamanan

| Aspek Keamanan | Risiko | Mitigasi yang Diterapkan | Lokasi Implementasi |
|---|---|---|---|
| **Isolasi Database Produksi** | Data uji mengotori/merusak `panicbttn2` operasional | `.firebaserc` dikunci ke `demo-panicbttn2`; `seed-emulator.js` dan `local-bridge.js` menolak host non-lokal kecuali opt-in eksplisit `BRIDGE_ALLOW_LIVE_RTDB=true` | `.firebaserc`, `seed-emulator.js`, `local-bridge.js` |
| **Integritas Data Output RTDB** | Client web memalsukan atau merusak node `incident_cctv_matches` | Rancangan Security Rules menetapkan `.write: false` untuk client pada `incident_cctv_matches` (hanya Admin SDK/backend yang menulis), ditambah `.validate` ketat pada seluruh field & enum serta `.indexOn` untuk efisiensi query | `database.rules.proposed.json` *(draft siap review, belum di-deploy)* |
| **Kerahasiaan URL Stream & Credential** | IP/URL RTMP ATCS atau API key bocor ke repository GitHub publik | File `functions/data/cctv-real.local.json`, `media-relay/mediamtx.local.yml`, `media-relay/*.exe`, `media-relay/*.key`, `media-relay/*.crt`, dan `.env*` seluruhnya masuk `.gitignore`; fitur proxy rewrite mengganti `rtmp://` menjadi URL proxy HLS/WebRTC | `functions/.gitignore`, `media-relay/.gitignore`, `cctvProvider.js` |
| **Perlindungan PII pada Log & Output** | Nama, nomor HP, email, password, token, atau URL RTMP tercetak di log atau tersalin ke `incident_cctv_matches` | `core/logger.js` otomatis menyensor field PII/credential (`[REDACTED]`) dan URL `rtmp://`/`rtsp://` (`[REDACTED_STREAM_URL]`); `contract.verification.test.js` memverifikasi 0 field PII pada output | `functions/src/core/logger.js`, `test/securityLogging.test.js`, `test/contract.verification.test.js` |
| **Ketahanan Kegagalan (*Fault Tolerance*)** | Payload korup, sumber CCTV gagal, atau jaringan putus menghentikan layanan | Global `try/catch` + fallback `cctv_status: "error"` pada kedua trigger Cloud Functions; isolasi error per-event & *exponential backoff* (`pollMs → 15s`) pada `local-bridge.js` | `functions/src/index.js`, `functions/scripts/local-bridge.js` |

---

## 4. Ringkasan Kesiapan Operasional

- **Lingkungan Pengujian & Otomasi:** 31/31 pengujian otomatis lulus (`npm test`, `npm run test:emulator`, `npm run test:bridge`, `npm run test:latency`), dengan median latensi end-to-end Emulator **`p50 = 54 ms`**.
- **Lingkungan Mandiri Frontend (Anggota 3):** Tersedia branch bersama `feat/cctv-integration`, seeder `npm run emulator:seed:demo`, mock JSON (`docs/mock-cctv-matches.json`), serta panduan handoff (`docs/cctv-frontend-handoff.docx`) tanpa memerlukan akses Firebase Console maupun credential produksi.
- **Lingkungan Uji Lapangan (Anggota 4):** Protokol & lembar pencatatan uji fisik terpisah tersedia di `docs/e2e-test-plan-backend-iot.md` untuk sesi pengujian 8–11 Januari 2027.
