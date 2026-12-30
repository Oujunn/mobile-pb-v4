# Laporan Pengujian Tahap 2 — Haversine & Firebase Local Emulator Suite

| Metadata | Keterangan |
|---|---|
| **Dokumen** | `docs/cctv-emulator-test-report.md` |
| **Tanggal Uji** | 30 Desember 2026 |
| **Referensi Kontrak** | `docs/cctv-data-contract.md` (v1.0.0) |
| **Lingkungan Uji** | Firebase Local Emulator Suite (`demo-panicbttn2`, RTDB Emulator `127.0.0.1:9000` + Functions Emulator `127.0.0.1:5001`), Node.js `v24.22.3`, OpenJDK `17.0.21.1` |
| **Status Firebase Produksi** | **100% Tidak Tersentuh** (menggunakan mode demo offline `demo-panicbttn2`) |

---

## 1. Ringkasan Eksekusi Pengujian

Seluruh pengujian otomatis (unit test dan integrasi end-to-end pada Firebase Emulator) **lulus 100%**:

| Suite Pengujian | Perintah Eksekusi | Jumlah Uji | Lulus | Gagal | Durasi |
|---|---|---:|---:|---:|---:|
| **Unit Tests** (`validators`, `cctvProvider`, `haversine`, `incidentProcessor`) | `npm test` (di `functions/`) | 15 | **15** | 0 | 106,8 ms |
| **E2E Integration Tests** (RTDB + Cloud Functions Emulator) | `npm run test:emulator` (di `functions/`) | 4 | **4** | 0 | 6.063,7 ms |
| **Total** | — | **19** | **19** | **0** | — |

---

## 2. Hasil Detail Unit Tests (`npm test`)

### Suite 1 — `Validators` (3/3 Lulus)
1. Validasi rentang koordinat WGS84 (`[-90, 90]`, `[-180, 180]`), konversi string numerik, serta penolakan `(0, 0)`, `null`, `NaN`, dan string kosong.
2. Normalisasi timestamp 10 digit (detik) dan 13 digit (milidetik) ke Unix epoch milidetik.
3. Sanitasi karakter terlarang key Firebase RTDB (`.`, `$`, `#`, `[`, `]`, `/`) sambil mempertahankan format push key standar (`-OKxExampleReport001`).

### Suite 2 — `CCTV Provider & Haversine Matcher` (5/5 Lulus)
1. Pembacaan dan normalisasi seluruh 10 entri `functions/data/cctv-dummy.json` tanpa mengubah dataset asli (8 `online`, 2 `offline`, `is_dummy: true`, `source: "dummy"`, `stream_url: null`).
2. Verifikasi jarak Haversine antara titik `reference` (`PB001`) dan koordinat aktual `PB_prototyp`: **`23.01` m**.
3. Pencocokan dari `PB_prototyp` pada radius default `500` m menghasilkan tepat **3 CCTV `online`** terurut jarak menaik (`CCTV001`: `140.74` m, `CCTV002`: `230.58` m, `CCTV003`: `412.5` m) dan mengecualikan `CCTV004` (`offline`, `393.96` m).
4. Pembatasan hasil `MAX_MATCHED_CCTV = 5` saat radius diperbesar ke `2000` m (`CCTV001`, `CCTV002`, `CCTV003`, `CCTV005`, `CCTV006`).
5. Koordinat jauh di luar jangkauan mengembalikan array kosong (`[]`).

### Suite 3 — `Deduplication Guard` (3/3 Lulus)
1. Transisi `active: false -> true` dengan `assigned_panic_id` kosong diproses sebagai event hardware.
2. Transisi `active: false -> true` dengan `assigned_panic_id` non-kosong di-skip (mencegah duplikasi event aplikasi).
3. Pembaruan non-aktivasi (`true -> true` dan `true -> false`) di-skip.

### Suite 4 — `Incident Processor & Output Data Contract` (4/4 Lulus)
1. Event hardware `PB_prototyp` → `incident_id: "hw_TESTER_PB_prototyp_1798600000000"`, `cctv_status: "matched"`, `matched_count: 3`.
2. Event aplikasi `mobile` & `web` → menggunakan `{report_id}` langsung sebagai `incident_id` (`matched` dan `no_match`).
3. Event hardware `PB001` tanpa koordinat → `cctv_status: "invalid_location"`, `latitude: null`, `longitude: null`, `matched_count: 0`.
4. Simulasi kegagalan pembacaan sumber data CCTV → `cctv_status: "error"` secara terkendali tanpa crash.

---

## 3. Hasil Detail E2E Integration Tests di Firebase Emulator (`npm run test:emulator`)

| Skenario E2E | Trigger Cloud Function | Waktu Eksekusi Function | Node Output di RTDB Emulator | Hasil Verifikasi |
|---|---|---:|---|---|
| **1. Hardware `PB_prototyp` aktif** (`assigned_panic_id: ""`) | `onPanicChannelUpdated` | 216,6 ms | `incident_cctv_matches/hw_TESTER_PB_prototyp_1798601000000` | **LULUS** — `matched`, `matched_count: 3`, `["CCTV001","CCTV002","CCTV003"]`, `CCTV001 = 140.74 m`, `CCTV004` offline tereksklusi |
| **1b. Reset `PB_prototyp`** (`active: true -> false`) | `onPanicChannelUpdated` | 2,8 ms | *(di-skip)* | **LULUS** — tidak memicu penulisan baru |
| **2. Dual-Write Mobile** (`public_panics` + `panicChannels` dengan `assigned_panic_id`) | `onPublicPanicCreated` + guard `onPanicChannelUpdated` | 59,5 ms + 1,8 ms (skip) | `incident_cctv_matches/-OKxEmuMobile001` | **LULUS** — hanya **1 record** tercipta (`event_source: "mobile"`, `CCTV001 = 128.06 m`), tidak ada duplikat hardware |
| **3. Web panic luar radius** (`-7.79558, 110.36949`) | `onPublicPanicCreated` | 7,0 ms | `incident_cctv_matches/-OKxEmuWebNoMatch001` | **LULUS** — `event_source: "web"`, `cctv_status: "no_match"`, `matched_count: 0` |
| **4. Hardware `PB001` tanpa koordinat** | `onPanicChannelUpdated` | 5,6 ms | `incident_cctv_matches/hw_TESTER_PB001_1798601300000` | **LULUS** — `event_source: "hardware"`, `cctv_status: "invalid_location"`, `matched_count: 0` |

---

## 4. Temuan Teknis Penting Selama Pengujian Emulator (Bukti CPMK IoT)

Pada eksekusi Emulator pertama, seluruh fungsi terpicu dengan sukses namun penulisan melalui `admin.database().ref(...)` mengarah ke namespace default berbeda (`demo-panicbttn2`) dibanding namespace trigger (`demo-panicbttn2-default-rtdb`).

**Perbaikan arsitektural yang diterapkan pada `functions/src/index.js`:**
- Mengganti target penulisan dari `admin.database().ref(...)` menjadi **`event.data.ref.root.child(...)`** (pada `onPublicPanicCreated`) dan **`event.data.after.ref.root.child(...)`** (pada `onPanicChannelUpdated`).
- **Dampak positif:** Menjamin output `incident_cctv_matches` selalu ditulis ke instance RTDB yang persis sama dengan sumber trigger — baik di Emulator lokal maupun di instance regional produksi (`asia-southeast1`) tanpa hardcode URL database.

---

## 5. Cara Menjalankan Pengujian Manual via Firebase Emulator UI

Untuk verifikasi visual atau pengambilan tangkapan layar laporan CPMK IoT:

```bash
# Terminal 1 — Masuk folder functions & nyalakan Emulator Suite
cd "D:/Pemrograman/Project Magang/mobile-pb-v4/functions"
npm run emulator:start

# Terminal 2 — Isi data awal perangkat uji ke Emulator lokal
cd "D:/Pemrograman/Project Magang/mobile-pb-v4/functions"
npm run emulator:seed
```

1. Buka **Firebase Emulator UI** di http://127.0.0.1:4000/database (namespace `demo-panicbttn2-default-rtdb`).
2. Ubah `panicChannels/TESTER/PB_prototyp/active` dari `false` menjadi `true`.
3. Amati node baru `incident_cctv_matches/hw_TESTER_PB_prototyp_<timestamp>` muncul secara otomatis berisi 3 CCTV online terdekat (`CCTV001`, `CCTV002`, `CCTV003`).
