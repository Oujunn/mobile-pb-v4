# CCTV Integration Data Contract — Panic Button IoT & Public Safety System

| Metadata | Keterangan |
|---|---|
| **Dokumen** | `docs/cctv-data-contract.md` |
| **Versi** | `1.0.0` (Tahap 1 — Analisis & Data Contract) |
| **Tanggal** | 30 Desember 2026 |
| **Penanggung Jawab** | Lead IoT & Backend Integration Engineer |
| **Scope** | Integrasi pencarian CCTV publik terdekat berbasis lokasi (Firebase Cloud Functions + algoritma Haversine) untuk Panic Button fisik (`ESP8266 NodeMCU`), Mobile (`React Native + Expo`), dan Web (`Laravel`) |
| **Status Implementasi** | **Draft Spesifikasi / Data Contract** — belum mencakup implementasi Cloud Functions, Haversine runtime, maupun deployment |

---

## 1. Tujuan Data Contract

Dokumen ini menjadi **kesepakatan antarmuka data (*single source of truth*)** antara peran **Lead IoT & Backend Integration Engineer** dan **Frontend & GIS Developer** sebelum tahap implementasi Firebase Cloud Functions dan visualisasi peta Leaflet.js dimulai.

Tujuan utama data contract ini:

1. **Menjamin konsistensi skema data** mulai dari input katalog CCTV, event kejadian Panic Button (perangkat fisik maupun aplikasi), hingga hasil pencocokan CCTV terdekat di Firebase Realtime Database.
2. **Menjaga integritas sistem Panic Button existing** (jalur alarm fisik `ESP8266` → `panicChannels` → `ESP8266 Receiver` OLED/Buzzer dan laporan `public_panics` tetap tidak diubah/tidak terganggu).
3. **Mencegah duplikasi pemrosesan event** ketika Panic Button diaktifkan melalui aplikasi mobile/web yang menulis ke dua node sekaligus (`public_panics` dan `panicChannels`).
4. **Memungkinkan pengembangan paralel**: Frontend & GIS Developer dapat mulai membangun komponen UI dan marker peta Leaflet.js menggunakan kontrak output dan contoh JSON pada dokumen ini sembari Backend mengembangkan Cloud Functions + Haversine.
5. **Mempermudah transisi dari dataset dummy ke API CCTV publik resmi** di masa mendatang melalui lapisan normalisasi input yang konsisten.

---

## 2. Analisis Repository & Struktur Firebase Existing

### 2.1 Arsitektur & Alur Event Existing (*As-Is*)

Berdasarkan audit repository `mobile-pb-v4` dan diagram arsitektur existing, sistem menggunakan **Firebase Realtime Database DB2** (`public_panics` & `panicChannels`) untuk ekosistem Panic Button publik dan IoT:

1. **Skenario Aplikasi Mobile (`React Native + Expo`) dan Web (`Laravel`)**
   - File sumber:
     - Mobile: `mobile-pb-v4/src/services/panicService.js` (`sendPanic()`)
     - Web: `public/js/users/panic-button.js` (event click `#panicButton`)
   - Alur eksekusi:
     1. Aplikasi mengambil koordinat GPS aktual pengguna (`latitude`, `longitude`) dan alamat reverse geocoding (Nominatim).
     2. Aplikasi menulis laporan baru dengan `push()` ke `public_panics/{report_id}` dengan `status: "active"`, `assigned_device`, `assigned_zone`, `created_at`, `updated_at`, dan pada mobile ditambahkan `source: "mobile"`, `category`, serta `emergency_type`.
     3. Aplikasi segera mengaktifkan perangkat IoT terkait dengan `update()` ke `panicChannels/{zone}/{deviceKey}` yang menyetel `active: true`, `assigned_panic_id: "{report_id}"`, `panic_latitude`, `panic_longitude`, dan `last_update`.
     4. Setelah 15 detik (`PANIC_DURATION = 15000`), aplikasi melakukan auto-off (`active: false`, `assigned_panic_id: ""`, `panic_latitude: null`, `panic_longitude: null`).

2. **Skenario Perangkat Fisik (`ESP8266 NodeMCU`)**
   - Perangkat fisik memicu alarm langsung pada node `panicChannels/{zone}/{deviceKey}` dengan mengubah `active: true` dan memperbarui `last_update`.
   - Tidak ada entri baru pada `public_panics`, sehingga field `assigned_panic_id` bernilai kosong (`""`) atau tidak diset.
   - `ESP8266 Receiver` di posko memantau `panicChannels` untuk mengaktifkan OLED dan Buzzer/Speaker.
   - Dashboard Admin (`public/js/dashboard.js` & `public/js/shared/emergency-notifications.js`) telah menerapkan pola pembedaan berbasis `assigned_panic_id`: jika `active === true` dan `assigned_panic_id` kosong, event diperlakukan sebagai **Tombol Fisik IoT**.

### 2.2 Struktur Firebase Existing (Hasil Inspeksi Read-Only)

```text
Firebase Realtime Database (DB2 — Public & IoT)
├── panicChannels
│   └── TESTER
│       ├── PB001
│       ├── PB002
│       └── PB_prototyp
└── public_panics
    └── {report_id}
```

#### Audit Field Aktual pada `panicChannels/TESTER`

| Field | Tipe Data Aktual | `PB_prototyp` | `PB001` | `PB002` | Keterangan |
|---|---|:---:|:---:|:---:|---|
| `active` | `boolean` | Ada (`false`) | Ada (`false`) | Ada (`false`) | Trigger utama aktivasi perangkat (`false` → `true`) |
| `assigned_panic_id` | `string` | Ada (`""`) | Ada (`""`) | Ada (`""`) | Kosong untuk tombol fisik; berisi `{report_id}` jika dipicu aplikasi |
| `device` | `string` | `"PB_prototyp"` | `"PB001"` | `"PB002"` | Identitas perangkat |
| `last_update` | `number` (Unix ms) | Ada (13 digit) | Ada (13 digit) | Ada (13 digit) | Timestamp pembaruan terakhir (milidetik) |
| `latitude` | `number` (float) | `-7.82501502228707` | **Belum ada** | **Belum ada** | Koordinat tetap perangkat fisik |
| `longitude` | `number` (float) | `110.36797887323898` | **Belum ada** | **Belum ada** | Koordinat tetap perangkat fisik |
| `lokasi` | `string` | `"RUANG1"` | `"RUANG1"` | `"RUANG2"` | Label ruangan/posko perangkat |
| `online` | `boolean` | Ada (`true`) | **Belum ada** | **Belum ada** | Status konektivitas perangkat |
| `zona` | `string` | `"TESTER"` | `"TESTER"` | `"TESTER"` | Nama zona/kanal perangkat |

> **Temuan Kunci Infrastruktur Existing:**
> 1. Pada zona `TESTER`, saat ini **hanya `PB_prototyp`** yang telah memiliki field `latitude`, `longitude`, dan `online`. Perangkat `PB001` dan `PB002` belum memiliki koordinat terdaftar di node `panicChannels/TESTER`.
> 2. Saat aplikasi Mobile/Web mengaktifkan perangkat, aplikasi juga menulis field sementara `panic_latitude` dan `panic_longitude` di `panicChannels/{zone}/{deviceKey}` lalu menghapusnya (`null`) saat auto-off. Untuk **Panic Button fisik**, backend **wajib** membaca `latitude` dan `longitude` perangkat (bukan `panic_latitude`/`panic_longitude`).

#### Audit Field Relevan pada `public_panics/{report_id}`

| Field | Tipe Data | Sumber | Keterangan |
|---|---|---|---|
| `latitude` | `number` (float) | Mobile & Web | Koordinat GPS pengguna saat tombol ditekan |
| `longitude` | `number` (float) | Mobile & Web | Koordinat GPS pengguna saat tombol ditekan |
| `address` | `string` | Mobile & Web | Hasil reverse geocoding (fallback: string `"lat, lng"`) |
| `created_at` | `number` (Unix ms) | Mobile & Web | Waktu pembuatan laporan (`Date.now()`) |
| `updated_at` | `number` (Unix ms) | Mobile & Web | Waktu pembaruan terakhir laporan |
| `status` | `string` | Mobile & Web | Status awal `"active"` (berubah: `menunggu` → `diproses` → `completed`) |
| `assigned_device` / `device_id` | `string` | Mobile & Web | Perangkat IoT yang dipasangkan ke akun pelapor |
| `assigned_zone` | `string` | Mobile & Web | Zona perangkat IoT |
| `source` | `string` (opsional) | Mobile (`"mobile"`), Web (tidak selalu ada) | Penanda asal aplikasi; jika tidak ada pada `public_panics`, dinormalisasi sebagai `"web"` |

### 2.3 File Repository Existing yang Relevan untuk Tahap Berikutnya

| File Existing | Peran Saat Ini | Relevansi Integrasi CCTV Berikutnya |
|---|---|---|
| `public/js/firebase-config.js` | Inisialisasi Firebase SDK `db1` & `db2` | Koneksi listener ke node baru `incident_cctv_matches` di `db2` |
| `public/js/dashboard.js` | Monitoring live `panicChannels` & `public_panics` Admin (sudah ada deduplikasi `assigned_panic_id`) | Menampilkan status & daftar CCTV terdekat pada alert/panel kejadian aktif |
| `public/js/recap-public.js` | Tabel rekap `public_panics` + modal peta Leaflet.js (`initLeafletMap()`) | Titik integrasi utama Frontend & GIS untuk menampilkan marker CCTV terdekat & radius pencarian di Leaflet |
| `public/js/petugas/dashboard.js` | Dashboard realtime petugas lapangan (`public_panics`) | Menampilkan daftar CCTV terdekat & tautan lokasi untuk respons lapangan |
| `public/js/IoT.js` | Monitoring & kontrol `panicChannels` | Referensi struktur `panicChannels` (catatan: tombol Panic manual Admin di halaman ini juga menulis `active: true` tanpa `assigned_panic_id`) |
| `public/js/shared/emergency-notifications.js` | Toast notifikasi realtime Admin & Petugas (termasuk listener `panicChannels` tanpa `assigned_panic_id`) | Referensi pola deduplikasi hardware vs aplikasi |
| `public/js/users/panic-button.js` | Trigger Panic Button Web User | Sumber event `public_panics` (tidak perlu diubah) |
| `mobile-pb-v4/src/services/panicService.js` | Trigger Panic Button Mobile User | Sumber event `public_panics` dengan `source: "mobile"` (tidak perlu diubah) |

---

## 3. Hasil Analisis dan Validasi Dataset CCTV Existing

### 3.1 Ringkasan Pemeriksaan Dataset

Dataset CCTV dummy existing berbentuk objek JSON valid dengan dua properti tingkat atas:
- `reference` (object): titik referensi pengujian (`pb_id: "PB001"`, `name: "Panic Button Kantor"`, `latitude: -7.82482330026254`, `longitude: 110.36790018286935`).
- `cctv` (array): berisi **10 entri CCTV** (`CCTV001` sampai `CCTV010`).

| Aspek Pemeriksaan | Hasil Validasi | Status |
|---|---|---|
| **Format & sintaks JSON** | JSON valid, struktur konsisten pada seluruh 10 elemen | Valid |
| **Kelengkapan field wajib** | Seluruh 10 entri memiliki 8 field lengkap (`cctv_id`, `name`, `latitude`, `longitude`, `location`, `status`, `source`, `is_dummy`) tanpa nilai `null` atau string kosong | Valid |
| **Keunikan ID (`cctv_id`)** | 10/10 unik (`CCTV001`–`CCTV010`), tidak ada duplikasi | Valid |
| **Tipe data koordinat** | `latitude` dan `longitude` bertipe `number` (float presisi 9 desimal), bukan string | Valid |
| **Rentang koordinat WGS84** | Latitude `[-7.841011078, -7.811333485]` (dalam `[-90, 90]`); Longitude `[110.362453542, 110.375162370]` (dalam `[-180, 180]`) — wilayah Yogyakarta | Valid |
| **Status operasional (`status`)** | 8 CCTV `"online"` (`CCTV001`, `CCTV002`, `CCTV003`, `CCTV005`, `CCTV006`, `CCTV007`, `CCTV009`, `CCTV010`) dan 2 CCTV `"offline"` (`CCTV004`, `CCTV008`) | Valid (baik untuk uji filter status) |
| **Penanda data dummy** | Seluruh 10 entri memiliki `source: "dummy"` dan `is_dummy: true` (boolean) | Valid |
| **Field opsional `stream_url`** | Tidak tersedia pada dataset dummy | Valid (ditangani sebagai opsional `null`) |
| **Kesiapan untuk Haversine** | **Siap digunakan langsung** tanpa modifikasi file dataset asli | **Siap** |

### 3.2 Analisis Kesesuaian Koordinat dengan Lokasi Pengujian Panic Button

Perbandingan koordinat referensi dataset dengan perangkat fisik existing di Firebase (`panicChannels/TESTER/PB_prototyp`):

| Titik | Latitude | Longitude | Selisih Jarak (Haversine) |
|---|---:|---:|---:|
| Dataset `reference` (`PB001`) | `-7.82482330026254` | `110.36790018286935` | Titik acuan |
| Firebase `panicChannels/TESTER/PB_prototyp` | `-7.82501502228707` | `110.36797887323898` | **23,01 meter** |

Selisih hanya **23,01 meter** membuktikan bahwa sebaran 10 CCTV dummy **sangat sesuai** dengan lokasi pengujian perangkat fisik `PB_prototyp` maupun pengujian aplikasi di area kantor/Yogyakarta.

#### Matriks Jarak Haversine Dataset Existing (Referensi Validasi, $R = 6.371.000\text{ m}$)

| `cctv_id` | `status` | Jarak dari `reference` (m) | Jarak dari `PB_prototyp` (m) | Arah Aktual dari `reference` | Label `location` di Dataset |
|---|---|---:|---:|---|---|
| `CCTV001` | `online` | `128.06` | `140.74` | Timur Laut ($39^\circ$) | Area Utara |
| `CCTV002` | `online` | `250.00` | `230.58` | Tenggara ($127^\circ$) | Area Timur |
| `CCTV003` | `online` | `390.51` | `412.50` | Barat Laut ($320^\circ$) | Area Barat |
| `CCTV004` | `offline` | `412.31` | `393.96` | Selatan ($194^\circ$) | Area Selatan |
| `CCTV005` | `online` | `715.89` | `731.81` | Timur Laut ($25^\circ$) | Area Tenggara |
| `CCTV006` | `online` | `860.23` | `837.86` | Tenggara ($144^\circ$) | Area Barat Daya |
| `CCTV007` | `online` | `1081.67` | `1104.22` | Barat Laut ($326^\circ$) | Area Utara Jauh |
| `CCTV008` | `offline` | `1140.17` | `1121.97` | Selatan ($195^\circ$) | Area Selatan Jauh |
| `CCTV009` | `online` | `1503.33` | `1524.06` | Utara ($4^\circ$) | Area Timur Jauh |
| `CCTV010` | `online` | `1969.76` | `1946.76` | Tenggara ($156^\circ$) | Area Barat Jauh |

#### Simulasi Cakupan Radius Pencarian terhadap `PB_prototyp` (Filter `status === "online"`)

| `search_radius` | Jumlah CCTV `online` Cocok | CCTV yang Cocok (Terurut Jarak) | Catatan Pengujian |
|---:|---:|---|---|
| `300` m | 2 | `CCTV001`, `CCTV002` | Radius ketat |
| **`500` m** *(rekomendasi default)* | **3** | `CCTV001` (140,74 m), `CCTV002` (230,58 m), `CCTV003` (412,50 m) | **Optimal**: menguji pemeringkatan jarak sekaligus memvalidasi pengecualian `CCTV004` (`offline`, 393,96 m) yang berada di dalam radius |
| `1000` m | 5 | `CCTV001`, `CCTV002`, `CCTV003`, `CCTV005`, `CCTV006` | Alternatif radius area lebih luas (`CCTV004` tetap tereksklusi) |
| `1500` m | 6 | `CCTV001`–`CCTV003`, `CCTV005`–`CCTV007` | `CCTV004` & `CCTV008` tereksklusi (`offline`) |
| `2000` m | 8 | Seluruh CCTV `online` (`CCTV001`–`CCTV010` kecuali `004`, `008`) | Mencakup seluruh dataset online |

### 3.3 Catatan Temuan & Risiko Dataset (Tanpa Mengubah Dataset Asli)

1. **Perbedaan ID referensi vs perangkat berkoordinat di Firebase:**
   - Objek `reference` pada dataset dummy mencantumkan `pb_id: "PB001"`, sedangkan di Firebase `panicChannels/TESTER` perangkat yang sudah memiliki `latitude`/`longitude` adalah `PB_prototyp`.
   - **Mitigasi:** Backend tidak boleh bergantung pada objek `reference` di dataset CCTV; objek `reference` diabaikan saat runtime. Koordinat kejadian fisik selalu diambil dari node `panicChannels/{zone}/{deviceKey}` di Firebase.
2. **Ketidaksesuaian label arah mata angin pada beberapa entri dummy:**
   - Beberapa label `name`/`location` tidak sesuai arah kompas geometris aktualnya dari titik acuan (contoh: `CCTV005` berlabel *"Area Tenggara"* tetapi koordinatnya di Timur Laut; `CCTV006` *"Area Barat Daya"* di Tenggara; `CCTV009` *"Area Timur Jauh"* di Utara; `CCTV010` *"Area Barat Jauh"* di Tenggara).
   - **Mitigasi:** Tidak memengaruhi validitas Haversine karena perhitungan murni memakai `latitude`/`longitude`. Dataset asli **tidak diubah**; catatan ini didokumentasikan agar tim Frontend & GIS memahami posisi marker saat plotting di Leaflet.js.
3. **Ketiadaan `stream_url` pada dataset dummy:**
   - Ditangani pada lapisan normalisasi input backend dengan default `null`, tanpa mengubah file dataset dummy.

---

## 4. CCTV Input Data Contract

Backend menerima sumber data CCTV melalui lapisan adaptor/normalisasi sehingga kompatibel baik untuk **dataset dummy existing** maupun **API CCTV publik resmi** di tahap selanjutnya.

### 4.1 Spesifikasi Field & Mapping

| Field Existing (Dataset Dummy) | Field Backend (Terkontrak) | Tipe Data | Wajib / Opsional | Aturan Validasi & Normalisasi | Contoh Nilai (Dataset Existing) |
|---|---|---|---|---|---|
| `cctv_id` | `cctv_id` | `string` | **Wajib** | Non-empty, trimmed, unik, aman sebagai key (`^[A-Za-z0-9_-]{1,64}$`) | `"CCTV001"` |
| `name` | `name` | `string` | **Wajib** | Non-empty, trimmed, panjang 1–150 karakter | `"CCTV Simulasi Area Utara"` |
| `latitude` | `latitude` | `number` | **Wajib** | Finite float, `-90 <= latitude <= 90`, bukan `NaN`/string kosong | `-7.823923979` |
| `longitude` | `longitude` | `number` | **Wajib** | Finite float, `-180 <= longitude <= 180`, bukan `NaN`/string kosong | `110.368626402` |
| `location` | `location` | `string` | **Wajib** | Non-empty, trimmed (fallback `"-"` jika sumber eksternal kosong) | `"Area Utara"` |
| `status` | `status` | `string` | **Wajib** | Lowercase enum: `"online"` \| `"offline"` \| `"unknown"` (hanya `"online"` yang diikutkan dalam matching default) | `"online"` |
| `source` | `source` | `string` | **Wajib** | Lowercase non-empty, misal `"dummy"` atau nama penyedia resmi (`"diskominfo_jogja"`) | `"dummy"` |
| `is_dummy` | `is_dummy` | `boolean` | **Wajib** | Strict boolean (`true` untuk dataset simulasi, `false` untuk API publik resmi) | `true` |
| *(tidak ada di dataset)* | `stream_url` | `string \| null` | **Opsional** | Jika diisi, harus URL valid `http://` atau `https://`; jika tidak ada, dinormalisasi menjadi `null` | `null` |

### 4.2 Aturan Normalisasi Struktur Input

- Pada dataset dummy existing, array CCTV dibungkus dalam root key `"cctv"` (`{ "reference": {...}, "cctv": [...] }`).
- Lapisan adaptor backend membaca array dari `payload.cctv` (atau langsung array/map jika disimpan di node Firebase `cctv_catalog/{cctv_id}`) dan **mengabaikan** properti `reference`.
- Jika suatu saat API CCTV publik resmi memakai nama field berbeda (misalnya `id`, `lat`, `lng`, `nama_cctv`, `is_active`), mapping dilakukan pada adaptor input tanpa mengubah kontrak `CCTV Input` maupun `Backend Output`.

### 4.3 Kesiapan untuk Algoritma Haversine

Dataset CCTV existing **100% siap digunakan** oleh algoritma Haversine karena:
- Seluruh 10 entri memiliki koordinat numerik WGS84 valid (`number`, bukan `string`).
- Tidak ada nilai `null`, `NaN`, maupun koordinat `(0, 0)`.
- Tersedia kombinasi CCTV `online` (8) dan `offline` (2) serta variasi jarak 128 m–1.970 m yang ideal untuk pengujian fungsional.

---

## 5. Incident Data Contract

Kontrak ini menormalisasi kejadian darurat dari **dua jalur sumber berbeda** menjadi satu struktur `Incident` internal sebelum diproses oleh mesin pencocokan Haversine.

### 5.1 Dua Skenario Event yang Didukung

| Atribut | Skenario 1: Panic Button Fisik (`hardware`) | Skenario 2: Aplikasi Mobile / Web (`mobile` / `web`) |
|---|---|---|
| **Node Trigger Firebase** | `panicChannels/{zone}/{deviceKey}` (`onValueUpdated`) | `public_panics/{report_id}` (`onValueCreated`) |
| **Kondisi Trigger** | `before.active !== true && after.active === true` **DAN** `assigned_panic_id` kosong | Entri baru dibuat di `public_panics/{report_id}` |
| **Format `incident_id`** | `hw_{zone}_{deviceKey}_{timestamp}` *(deterministik & key-safe)* | `{report_id}` *(langsung menggunakan push key `public_panics`)* |
| **Nilai `event_source`** | `"hardware"` | `"mobile"` (jika `report.source === "mobile"`) atau `"web"` (default selain `"mobile"`) |
| **Referensi ID (`device_id` / `report_id`)** | `device_id`: nilai `after.device` atau `{deviceKey}` (`report_id: null`) | `report_id`: `{report_id}` (`device_id`: `report.assigned_device` atau `report.device_id` jika ada) |
| **Sumber Koordinat** | `after.latitude` & `after.longitude` terdaftar di node perangkat `panicChannels/{zone}/{deviceKey}` | `report.latitude` & `report.longitude` dari GPS laporan pada `public_panics/{report_id}` |
| **Sumber `timestamp`** | `after.last_update` (dinormalisasi ke Unix ms; fallback waktu server `Date.now()`) | `report.created_at` (dinormalisasi ke Unix ms; fallback `updated_at` / `Date.now()`) |

### 5.2 Skema Internal `Incident` (Terstandarisasi)

| Field | Tipe Data | Wajib / Opsional | Aturan Validasi |
|---|---|---|---|
| `incident_id` | `string` | **Wajib** | Unik, tanpa karakter terlarang Firebase RTDB (`.`, `$`, `#`, `[`, `]`, `/`) |
| `event_source` | `string` | **Wajib** | Enum ketat: `"hardware"` \| `"mobile"` \| `"web"` |
| `device_id` | `string \| null` | **Kondisional** | Wajib jika `event_source === "hardware"`; opsional (diisi jika tersedia) untuk `"mobile"` / `"web"` |
| `report_id` | `string \| null` | **Kondisional** | Wajib jika `event_source` adalah `"mobile"` atau `"web"`; `null` untuk `"hardware"` |
| `zone` | `string \| null` | **Opsional** | Nilai `{zone}` dari path `panicChannels` atau `assigned_zone` dari `public_panics` |
| `latitude` | `number \| null` | **Wajib untuk matching** | Valid WGS84 `[-90, 90]`; jika tidak valid/kosong → output status `"invalid_location"` |
| `longitude` | `number \| null` | **Wajib untuk matching** | Valid WGS84 `[-180, 180]`; jika tidak valid/kosong → output status `"invalid_location"` |
| `timestamp` | `number` | **Wajib** | Unix epoch **milidetik** (integer 13 digit; jika 10 digit detik, dikalikan `1000`) |

### 5.3 Mekanisme Pencegahan Duplikasi Menggunakan `assigned_panic_id`

Ketika pengguna menekan Panic Button di aplikasi Mobile atau Web, sistem existing melakukan **dua penulisan berurutan** ke Firebase:
1. `push()` ke `public_panics/{report_id}`
2. `update()` ke `panicChannels/{zone}/{deviceKey}` dengan `active: true` dan `assigned_panic_id: "{report_id}"`

Tanpa mekanisme deduplikasi, kedua Cloud Function trigger akan berjalan dan menghasilkan **dua record hasil CCTV untuk satu kejadian yang sama**. Aturan pencegahan duplikasi yang ditetapkan:

1. **Rule 1 — Trigger `panicChannels/{zone}/{deviceKey}` (`onValueUpdated`):**
   - Hanya memproses transisi **`before.active !== true` menuju `after.active === true`** (mengabaikan update heartbeat/reset/`active: false`).
   - Memeriksa field `after.assigned_panic_id`:
     - Jika `typeof after.assigned_panic_id === "string" && after.assigned_panic_id.trim() !== ""` → **ABAIKAN (SKIP)**, karena kejadian tersebut berasal dari aplikasi Mobile/Web dan sudah ditangani oleh trigger `public_panics/{report_id}`.
     - Jika `assigned_panic_id` kosong (`""`, `null`, atau `undefined`) → **PROSES** sebagai kejadian fisik (`event_source: "hardware"`).
2. **Rule 2 — Trigger `public_panics/{report_id}` (`onValueCreated`):**
   - Memproses setiap laporan baru satu kali dengan `incident_id = {report_id}`.
   - Tidak memproses ulang saat petugas memperbarui `status` laporan (`menunggu` → `diproses` → `completed`) karena menggunakan trigger `onValueCreated` (bukan `onValueUpdated`).
3. **Rule 3 — Idempotensi Penulisan Output:**
   - Karena `incident_id` bersifat deterministik (`{report_id}` untuk aplikasi dan `hw_{zone}_{deviceKey}_{timestamp}` untuk hardware), retry otomatis Cloud Functions (at-least-once delivery) akan menimpa node `incident_cctv_matches/{incident_id}` yang sama alih-alih membuat entri ganda.

> **Catatan Operasional Admin (`/iot`):** Pada `public/js/IoT.js`, tombol tes *Trigger Panic* manual dari halaman Admin juga menulis `active: true` tanpa `assigned_panic_id`. Dengan kontrak di atas, pemicuan tersebut akan diperlakukan konsisten seperti event `hardware` menggunakan koordinat perangkat.

---

## 6. Backend Output Data Contract

Hasil pencarian CCTV terdekat disimpan oleh Cloud Functions pada node baru di **Firebase Realtime Database DB2**:

```text
incident_cctv_matches/{incident_id}
```

### 6.1 Skema Root Object `incident_cctv_matches/{incident_id}`

| Field | Tipe Data | Wajib / Opsional | Deskripsi & Aturan |
|---|---|---|---|
| `incident_id` | `string` | **Wajib** | Identitas unik kejadian (sama dengan key node) |
| `event_source` | `string` | **Wajib** | Sumber event: `"hardware"` \| `"mobile"` \| `"web"` |
| `device_id` | `string \| null` | **Kondisional** | ID perangkat IoT (wajib berisi string pada `"hardware"`; dapat diisi ID perangkat terpasang atau `null` pada `"mobile"`/`"web"`) |
| `report_id` | `string \| null` | **Kondisional** | Push key laporan `public_panics` (wajib berisi string pada `"mobile"`/`"web"`; `null` pada `"hardware"`) |
| `latitude` | `number \| null` | **Wajib** | Latitude titik kejadian yang dipakai dalam perhitungan (`null` jika input tidak valid) |
| `longitude` | `number \| null` | **Wajib** | Longitude titik kejadian yang dipakai dalam perhitungan (`null` jika input tidak valid) |
| `timestamp` | `number` | **Wajib** | Waktu kejadian (Unix epoch milidetik, int64) |
| `matched_at` | `number` | **Opsional (direkomendasikan)** | Waktu selesai pemrosesan backend Cloud Functions (Unix epoch milidetik) untuk audit latensi |
| `search_radius` | `number` | **Wajib** | Radius pencarian Haversine dalam satuan **meter** (default: `500`) |
| `cctv_status` | `string` | **Wajib** | Enum status integrasi: `"matched"` \| `"no_match"` \| `"invalid_location"` \| `"error"` |
| `matched_count` | `number` | **Opsional (direkomendasikan)** | Jumlah CCTV pada `matched_cctv` (`0` jika tidak ada kecocokan) — memudahkan rendering UI karena RTDB menghapus array kosong `[]` |
| `matched_cctv` | `array<MatchedCCTV>` | **Wajib pada `"matched"`** | Daftar CCTV terdekat yang **terurut menaik (`ASC`) berdasarkan `distance_m`**. Pada status selain `"matched"`, tidak ada item (`[]`, perhatikan perilaku RTDB di catatan bawah) |
| `error_message` | `string \| null` | **Opsional** | Pesan diagnostik singkat (non-sensitif) bila `cctv_status` adalah `"invalid_location"` atau `"error"`; `null` saat normal |

### 6.2 Skema Item pada `matched_cctv[]`

| Field | Tipe Data | Wajib / Opsional | Deskripsi & Aturan |
|---|---|---|---|
| `cctv_id` | `string` | **Wajib** | ID unik CCTV dari katalog input |
| `name` | `string` | **Wajib** | Nama tampilan CCTV |
| `latitude` | `number` | **Wajib** | Latitude kamera CCTV (WGS84 float) |
| `longitude` | `number` | **Wajib** | Longitude kamera CCTV (WGS84 float) |
| `distance_m` | `number` | **Wajib** | Jarak Haversine dari titik kejadian ke CCTV dalam **meter**, dibulatkan 2 angka di belakang koma (contoh: `140.74`) |
| `is_dummy` | `boolean` | **Wajib** | Penanda apakah data berasal dari dataset dummy (`true`) atau sumber publik resmi (`false`) |
| `location` | `string` | **Opsional** | Nama area/lokasi CCTV untuk memperkaya popup Leaflet |
| `stream_url` | `string \| null` | **Opsional** | Tautan stream resmi bila tersedia (`null` untuk dataset dummy) |

### 6.3 Definisi Enum `cctv_status`

| Nilai `cctv_status` | Kondisi Terjadi | Isi `matched_cctv` | Perilaku yang Diharapkan di Frontend |
|---|---|---|---|
| `"matched"` | Lokasi valid dan ditemukan ≥ 1 CCTV berstatus `"online"` dalam `search_radius` | Array ≥ 1 item terurut `distance_m` ASC | Plot marker kejadian + lingkaran `search_radius` + marker semua CCTV cocok; tampilkan badge `Dummy` bila `is_dummy === true` |
| `"no_match"` | Lokasi valid, proses sukses, tetapi 0 CCTV `"online"` berada dalam `search_radius` | Kosong (`[]` / tidak ada key di RTDB) | Tampilkan info *"Tidak ditemukan CCTV online dalam radius X meter"* |
| `"invalid_location"` | `latitude`/`longitude` kosong, `null`, bukan angka, `(0, 0)`, atau di luar rentang WGS84 | Kosong (`[]` / tidak ada key di RTDB) | Tampilkan peringatan *"Lokasi kejadian tidak valid untuk pencarian CCTV"* |
| `"error"` | Terjadi kegagalan internal backend / gagal membaca katalog CCTV / timeout API eksternal | Kosong (`[]` / tidak ada key di RTDB) | Tampilkan fallback *"Pencarian CCTV gagal diproses"*; alarm Panic Button tetap tampil normal |

### 6.4 Catatan Kompatibilitas Firebase Realtime Database

1. **Perilaku Array Kosong (`[]`) dan `null` di Firebase RTDB:**
   - Firebase RTDB **tidak menyimpan properti bernilai `null` atau array kosong `[]`** (node tersebut otomatis dihilangkan saat disimpan).
   - Oleh karena itu, field `matched_count` (integer `0`, `1`, `2`, dst.) sangat disarankan tetap disimpan bersama `cctv_status`, dan Frontend **wajib** memakai fallback defensif saat membaca `matched_cctv`.
2. **Representasi Array di RTDB:**
   - Array `matched_cctv` disimpan di RTDB sebagai objek berindeks integer sekuensial (`"0"`, `"1"`, `"2"`, ...) dan otomatis dibaca kembali sebagai JavaScript Array oleh Firebase SDK.
3. **Batas Ukuran Payload:**
   - Jumlah maksimum CCTV yang disimpan dalam `matched_cctv` dibatasi (rekomendasi: **maksimal 5 CCTV terdekat**, `MAX_MATCHED_CCTV = 5`) agar payload tetap ringkas dan rendering Leaflet tetap responsif.

---

## 7. Contoh JSON (Referensi Frontend & GIS Developer)

> **PENTING — LABEL CONTOH:** Seluruh JSON di bawah ini adalah **CONTOH REFERENSI BERDASARKAN DATASET CCTV DUMMY EXISTING** dan hasil simulasi perhitungan Haversine ($R = 6.371.000\text{ m}$), **BUKAN** hasil keluaran backend Cloud Functions yang sudah berjalan di produksi. Tidak ada credential maupun data pribadi pengguna yang digunakan.

### 7.1 Contoh 1 — Status `"matched"` (Skenario Panic Button Fisik: `PB_prototyp`, Radius `500` m)

Menggunakan koordinat perangkat existing `panicChannels/TESTER/PB_prototyp` (`-7.82501502228707, 110.36797887323898`) terhadap dataset CCTV dummy (`CCTV004` pada jarak `393.96` m tidak disertakan karena `status: "offline"`):

```json
{
  "incident_id": "hw_TESTER_PB_prototyp_1798600000000",
  "event_source": "hardware",
  "device_id": "PB_prototyp",
  "report_id": null,
  "latitude": -7.82501502228707,
  "longitude": 110.36797887323898,
  "timestamp": 1798600000000,
  "matched_at": 1798600000420,
  "search_radius": 500,
  "cctv_status": "matched",
  "matched_count": 3,
  "matched_cctv": [
    {
      "cctv_id": "CCTV001",
      "name": "CCTV Simulasi Area Utara",
      "latitude": -7.823923979,
      "longitude": 110.368626402,
      "distance_m": 140.74,
      "is_dummy": true,
      "location": "Area Utara",
      "stream_url": null
    },
    {
      "cctv_id": "CCTV002",
      "name": "CCTV Simulasi Area Timur",
      "latitude": -7.826172282,
      "longitude": 110.36971573,
      "distance_m": 230.58,
      "is_dummy": true,
      "location": "Area Timur",
      "stream_url": null
    },
    {
      "cctv_id": "CCTV003",
      "name": "CCTV Simulasi Area Barat",
      "latitude": -7.822125337,
      "longitude": 110.365630749,
      "distance_m": 412.5,
      "is_dummy": true,
      "location": "Area Barat",
      "stream_url": null
    }
  ],
  "error_message": null
}
```

### 7.2 Contoh 2 — Status `"matched"` (Skenario Aplikasi Mobile/Web: `public_panics`, Radius `500` m)

Menggunakan contoh push key simulasi `-OKxExampleReport001` pada koordinat referensi area kantor (`-7.82482330026254, 110.36790018286935`):

```json
{
  "incident_id": "-OKxExampleReport001",
  "event_source": "mobile",
  "device_id": "PB_prototyp",
  "report_id": "-OKxExampleReport001",
  "latitude": -7.82482330026254,
  "longitude": 110.36790018286935,
  "timestamp": 1798600120000,
  "matched_at": 1798600120350,
  "search_radius": 500,
  "cctv_status": "matched",
  "matched_count": 3,
  "matched_cctv": [
    {
      "cctv_id": "CCTV001",
      "name": "CCTV Simulasi Area Utara",
      "latitude": -7.823923979,
      "longitude": 110.368626402,
      "distance_m": 128.06,
      "is_dummy": true,
      "location": "Area Utara",
      "stream_url": null
    },
    {
      "cctv_id": "CCTV002",
      "name": "CCTV Simulasi Area Timur",
      "latitude": -7.826172282,
      "longitude": 110.36971573,
      "distance_m": 250.0,
      "is_dummy": true,
      "location": "Area Timur",
      "stream_url": null
    },
    {
      "cctv_id": "CCTV003",
      "name": "CCTV Simulasi Area Barat",
      "latitude": -7.822125337,
      "longitude": 110.365630749,
      "distance_m": 390.51,
      "is_dummy": true,
      "location": "Area Barat",
      "stream_url": null
    }
  ],
  "error_message": null
}
```

### 7.3 Contoh 3 — Status `"no_match"` (Lokasi Valid di Luar Cakupan CCTV)

```json
{
  "incident_id": "-OKxExampleReport002",
  "event_source": "web",
  "device_id": "PB001",
  "report_id": "-OKxExampleReport002",
  "latitude": -7.79558,
  "longitude": 110.36949,
  "timestamp": 1798600300000,
  "matched_at": 1798600300280,
  "search_radius": 500,
  "cctv_status": "no_match",
  "matched_count": 0,
  "matched_cctv": [],
  "error_message": null
}
```

### 7.4 Contoh 4 — Status `"invalid_location"` (Perangkat Fisik Tanpa Koordinat, misal `PB001` Existing)

```json
{
  "incident_id": "hw_TESTER_PB001_1798600450000",
  "event_source": "hardware",
  "device_id": "PB001",
  "report_id": null,
  "latitude": null,
  "longitude": null,
  "timestamp": 1798600450000,
  "matched_at": 1798600450110,
  "search_radius": 500,
  "cctv_status": "invalid_location",
  "matched_count": 0,
  "matched_cctv": [],
  "error_message": "Koordinat latitude/longitude kejadian tidak tersedia atau tidak valid."
}
```

### 7.5 Contoh 5 — Status `"error"` (Kegagalan Baca Sumber Data CCTV)

```json
{
  "incident_id": "hw_TESTER_PB_prototyp_1798600600000",
  "event_source": "hardware",
  "device_id": "PB_prototyp",
  "report_id": null,
  "latitude": -7.82501502228707,
  "longitude": 110.36797887323898,
  "timestamp": 1798600600000,
  "matched_at": 1798600605120,
  "search_radius": 500,
  "cctv_status": "error",
  "matched_count": 0,
  "matched_cctv": [],
  "error_message": "Gagal mengambil metadata CCTV dari sumber data."
}
```

---

## 8. Aturan Validasi Data

### 8.1 Validasi Koordinat Kejadian (Incident)

1. `latitude` dan `longitude` harus berupa angka berhingga (`typeof v === "number" && Number.isFinite(v)`). Jika diterima sebagai string numerik (misal dari perangkat IoT tertentu), konversi dengan `Number(v)` hanya bila string non-kosong.
2. Rentang geografis WGS84 wajib dipenuhi:
   - `-90 <= latitude <= 90`
   - `-180 <= longitude <= 180`
3. Koordinat null-island `(latitude === 0 && longitude === 0)` ditolak sebagai tidak valid (mengantisipasi default GPS belum terkunci pada `recap-public.js` / modul GPS).
4. Bila salah satu aturan di atas gagal → proses pencarian Haversine dihentikan dan backend menulis hasil dengan `cctv_status: "invalid_location"`.

### 8.2 Validasi Entri Katalog CCTV

1. Setiap item CCTV divalidasi secara individual (*skip invalid item, fail-soft*), sehingga 1 data CCTV rusak tidak menggagalkan seluruh pencarian.
2. Syarat entri CCTV layak diikutkan dalam perhitungan Haversine:
   - `cctv_id` dan `name` non-empty string.
   - `latitude` dan `longitude` valid sesuai aturan 8.1.
   - `status === "online"` (case-insensitive setelah `.toLowerCase().trim()`). Entri berstatus `"offline"` (seperti `CCTV004` dan `CCTV008`) **dikecualikan** dari `matched_cctv`.
   - `is_dummy` bertipe boolean.

### 8.3 Validasi Parameter Pencarian & Output

1. `search_radius`: angka positif dalam meter, default **`500`**, batas konfigurasi `100 <= search_radius <= 5000`.
2. `distance_m`: angka `>= 0` dan `<= search_radius`, dibulatkan 2 desimal (`Math.round(dist * 100) / 100`).
3. Pengurutan hasil: wajib menaik berdasarkan `distance_m` (jika jarak sama persis, tie-break alfabetis berdasarkan `cctv_id`).
4. Batas hasil: maksimal 5 CCTV terdekat (`MAX_MATCHED_CCTV = 5`) per kejadian.
5. Sanitasi key Firebase RTDB: setiap karakter `.`, `$`, `#`, `[`, `]`, `/` pada komponen `incident_id` wajib diganti dengan `_`.
6. Normalisasi timestamp: seluruh `timestamp` dan `matched_at` disimpan sebagai Unix epoch **milidetik** (13 digit integer).

---

## 9. Rancangan Node Firebase

Integrasi CCTV hanya menambahkan **node baru secara non-destruktif** pada Firebase Realtime Database DB2 tanpa mengubah struktur node existing (`panicChannels`, `public_panics`, `users`).

```text
Firebase Realtime Database (DB2 — panicbttn2)
├── panicChannels/                        [EXISTING — READ ONLY oleh Cloud Functions]
│   └── TESTER/
│       ├── PB001
│       ├── PB002
│       └── PB_prototyp                   (memiliki latitude, longitude, online)
│
├── public_panics/                        [EXISTING — READ ONLY oleh Cloud Functions]
│   └── {report_id}
│
├── cctv_catalog/                         [USULAN OPSIONAL — Katalog CCTV untuk tahap 2]
│   └── {cctv_id}                         (CCTV001..CCTV010, dapat diganti sumber API resmi)
│
└── incident_cctv_matches/                [NODE BARU — WRITE oleh Cloud Functions, READ oleh Frontend]
    ├── {report_id}                       (hasil untuk event mobile / web)
    └── hw_{zone}_{deviceKey}_{timestamp} (hasil untuk event hardware fisik)
```

### Pertimbangan Indeks & Query (Untuk Tahap Implementasi Berikutnya)

- Lookup kejadian spesifik oleh Frontend menggunakan **direct path read**: `incident_cctv_matches/{incident_id}` → kompleksitas $O(1)$, tidak memerlukan scan seluruh node.
- Untuk menampilkan riwayat hasil CCTV terbaru pada Dashboard Admin/Petugas, gunakan `query(ref(db2, "incident_cctv_matches"), orderByChild("timestamp"), limitToLast(20))` (nantinya direkomendasikan menambahkan `.indexOn: ["timestamp", "device_id"]` pada Security Rules saat tahap implementasi disetujui).
- **Isolasi jalur alarm:** Node `incident_cctv_matches` terpisah dari `panicChannels` dan `public_panics` sehingga kegagalan atau latensi pencarian CCTV **tidak pernah menghambat** aktivasi buzzer/OLED posko maupun penyimpanan laporan darurat.

---

## 10. Panduan Integrasi untuk Anggota Frontend & GIS Developer

Panduan ini disusun khusus untuk integrasi ke codebase Web Laravel existing (`public/js/recap-public.js`, `public/js/dashboard.js`, `public/js/petugas/dashboard.js`) menggunakan **Firebase Realtime SDK (`db2`)** dan **Leaflet.js + OpenStreetMap**.

### 10.1 Cara Membaca Data dari Firebase RTDB

Gunakan instance `db2` yang sudah tersedia di `public/js/firebase-config.js`:

1. **Dari laporan aplikasi (`public_panics/{report_id}`) — misal di `recap-public.js` atau `petugas/dashboard.js`:**
   - Langsung berlangganan (*subscribe*) ke `ref(db2, "incident_cctv_matches/" + reportId)` menggunakan `onValue()`.
   - Karena `incident_id === reportId`, tidak perlu query tambahan.
   - Ingat untuk memanggil fungsi `unsubscribe()` saat modal detail/peta ditutup agar tidak terjadi kebocoran listener.

2. **Dari event perangkat fisik (`panicChannels/{zone}/{deviceKey}`) — misal di `dashboard.js`:**
   - Jika `deviceData.assigned_panic_id` terisi → baca `incident_cctv_matches/{assigned_panic_id}`.
   - Jika `deviceData.assigned_panic_id` kosong (tombol fisik murni) → bentuk key `hw_{zone}_{deviceKey}_{last_update}` **atau** baca entri terbaru berdasarkan `device_id` (`orderByChild("device_id").equalTo(deviceId)` + `limitToLast(1)`).

### 10.2 Parsing Defensif (Wajib untuk Firebase RTDB)

Karena Firebase RTDB menghapus properti `null` dan array kosong `[]`, Frontend **wajib** menormalisasi payload sebelum dirender:

```javascript
function normalizeCctvMatchPayload(raw) {
  if (!raw || typeof raw !== "object") {
    return { status: "pending", list: [], radius: 500 };
  }
  const rawList = raw.matched_cctv;
  const list = Array.isArray(rawList)
    ? rawList.filter(Boolean)
    : rawList && typeof rawList === "object"
      ? Object.values(rawList).filter(Boolean)
      : [];

  return {
    status: raw.cctv_status || "error",
    radius: Number(raw.search_radius) || 500,
    list: list.sort((a, b) => Number(a.distance_m) - Number(b.distance_m)),
    errorMessage: raw.error_message || null,
  };
}
```

### 10.3 Pemetaan State UI Berdasarkan `cctv_status`

| State / `cctv_status` | Tampilan yang Direkomendasikan pada Modal / Panel |
|---|---|
| *Node belum ada* (`pending`) | Tampilkan skeleton / indikator *"Mencari CCTV terdekat..."* (tunggu beberapa ratus milidetik setelah event Panic masuk) |
| `"matched"` | Tampilkan jumlah CCTV ditemukan, daftar terurut dari terdekat (`distance_m` dalam meter), dan render seluruh marker di peta Leaflet |
| `"no_match"` | Tampilkan badge netral *"Tidak ada CCTV online dalam radius `{search_radius}` m"* |
| `"invalid_location"` | Tampilkan badge peringatan *"Koordinat kejadian tidak valid untuk pencarian CCTV"* |
| `"error"` | Tampilkan badge info/error ringan *"Layanan pencocokan CCTV sedang terkendala"* tanpa mengganggu fungsi penanganan laporan |

### 10.4 Panduan Visualisasi Peta Leaflet.js (`recap-public.js` & Dashboard)

1. **Layer terpisah (`L.layerGroup()`):** Simpan marker CCTV dan lingkaran radius dalam satu `L.layerGroup()` khusus (misal `cctvLayerGroup`) agar mudah dibersihkan (`cctvLayerGroup.clearLayers()`) setiap kali modal peta dibuka untuk laporan berbeda.
2. **Elemen peta yang dirender saat `cctv_status === "matched"`:**
   - **Marker merah (existing):** Titik kejadian (`[data.latitude, data.longitude]`).
   - **Lingkaran radius pencarian:** `L.circle([data.latitude, data.longitude], { radius: data.search_radius })` dengan opacity rendah agar area pencarian terlihat jelas.
   - **Marker biru/hijau CCTV:** Untuk setiap item di `matched_cctv`, plot `L.marker([item.latitude, item.longitude])` dengan popup berisi:
     - Nama CCTV (`item.name`) & ID (`item.cctv_id`)
     - Jarak (`${item.distance_m} m`)
     - Badge **[Data Simulasi / Dummy]** apabila `item.is_dummy === true`
     - Tautan *Lihat Stream* hanya jika `item.stream_url` bernilai non-null
3. **Auto-fit viewport:** Gunakan `map.fitBounds(bounds, { padding: [32, 32] })` yang mencakup titik kejadian dan seluruh marker `matched_cctv`, agar petugas langsung melihat konteks spasial tanpa perlu zoom manual.
4. **Sanitasi XSS:** Selalu bungkus field string (`name`, `cctv_id`, `location`) dengan fungsi `escapeHtml()` yang sudah tersedia di `recap-public.js` sebelum dimasukkan ke HTML popup Leaflet.

---

## 11. Ringkasan Keputusan Arsitektur (Bukti Pendukung CPMK IoT)

| No | Keputusan Teknis | Alternatif yang Dipertimbangkan | Alasan Teknis Pemilihan |
|---|---|---|---|
| 1 | **Memisahkan output CCTV ke node baru `incident_cctv_matches/{incident_id}`** | Menyisipkan `matched_cctv` langsung ke dalam `panicChannels` atau `public_panics` | Menjaga prinsip *separation of concerns* dan *zero breaking change*: firmware ESP8266 Receiver tidak perlu mem-parsing payload besar pada `panicChannels`, serta kegagalan pencarian CCTV tidak memblokir alarm darurat. |
| 2 | **Deduplikasi dua jalur menggunakan `assigned_panic_id`** | Mengubah aplikasi Mobile/Web agar tidak menulis ke `panicChannels`, atau hanya mendengarkan satu node | Konsisten dengan mekanisme existing di `dashboard.js` dan `emergency-notifications.js` tanpa memodifikasi source code aplikasi existing; mendukung penuh tombol fisik murni maupun aplikasi. |
| 3 | **Normalisasi input melalui adaptor tanpa mengubah dataset dummy asli** | Mengedit file dataset dummy atau hardcode field dataset langsung ke logika Haversine | Menjaga integritas dataset pengujian sekaligus memastikan migrasi ke API CCTV publik resmi cukup mengganti adaptor sumber data tanpa menyentuh rumus Haversine maupun Frontend. |
| 4 | **Filter ketat `status === "online"` dan radius default `500` m (`MAX_MATCHED_CCTV = 5`)** | Mengembalikan semua CCTV termasuk `offline`, atau tanpa batas jumlah | Memberikan informasi operasional yang akurat bagi petugas (CCTV offline tidak dapat dipantau), menjaga payload RTDB ringan, dan sesuai sebaran dataset uji (3 CCTV online cocok + 1 CCTV offline tereksklusi dalam radius 500 m). |
| 5 | **Standarisasi 4 status integrasi (`matched`, `no_match`, `invalid_location`, `error`) + `matched_count`** | Hanya mengembalikan array hasil atau mengosongkan node saat gagal | Memudahkan observability, penanganan error eksplisit (misal perangkat `PB001`/`PB002` yang belum memiliki koordinat di Firebase), serta mengantisipasi perilaku RTDB yang menghapus array kosong `[]`. |
| 6 | **ID deterministik (`{report_id}` untuk aplikasi, `hw_{zone}_{deviceKey}_{timestamp}` untuk fisik)** | Menggunakan `push()` baru untuk setiap hasil pencocokan | Memungkinkan lookup $O(1)$ langsung dari laporan aplikasi di Frontend dan menjamin idempotensi terhadap eksekusi ulang (*at-least-once*) Firebase Cloud Functions. |
