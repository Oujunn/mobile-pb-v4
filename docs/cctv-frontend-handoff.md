# Panduan Handoff Frontend & GIS Developer — Integrasi Hasil Pencarian CCTV

| Informasi | Keterangan |
|---|---|
| **Dokumen** | `docs/cctv-frontend-handoff.md` (versi Word: `docs/cctv-frontend-handoff.docx`) |
| **Versi** | `1.1.0` — Termasuk Panduan Lingkungan Pengembangan Mandiri (Mock Data & Firebase Local Emulator) |
| **Ditujukan Untuk** | Anggota **Frontend & GIS Developer** (Dashboard Web Laravel + Leaflet.js) |
| **Disusun Oleh** | Lead IoT & Backend Integration Engineer |
| **Referensi Teknis** | `docs/cctv-data-contract.md`, `docs/mock-cctv-matches.json`, `functions/src/core/incidentProcessor.js` |
| **Status Backend** | Selesai dikembangkan dan lulus 19/19 pengujian otomatis pada Firebase Local Emulator Suite (`demo-panicbttn2`) |

---

## 1. Gambaran Singkat: Apa yang Perlu Dilakukan Frontend?

Anda **tidak perlu** menghitung jarak Haversine sendiri, **tidak perlu** membaca dataset CCTV mentah di browser, dan **tidak membutuhkan akses Firebase Console maupun credential produksi** untuk mengembangkan tampilan dashboard & peta Leaflet.

Semua proses berat sudah dikerjakan otomatis oleh backend (**Firebase Cloud Functions**):
1. Ketika tombol Panic Button ditekan (baik tombol fisik ESP8266 maupun aplikasi Mobile/Web), backend otomatis mencari CCTV **online** terdekat dalam radius `500` meter (maksimal `5` kamera, sudah diurutkan dari yang paling dekat).
2. Backend menyimpan hasilnya ke satu node khusus di **Firebase Realtime Database**:

```text
incident_cctv_matches/{incident_id}
```

**Tugas Frontend & GIS Developer cukup 3 langkah:**
1. Membaca data hasil CCTV (memakai **Mock Data JSON** di awal, lalu beralih ke **Firebase Local Emulator** di laptop Anda sendiri).
2. Menampilkan status pencarian dan daftar CCTV terdekat di panel/modal dashboard.
3. Menampilkan marker CCTV dan lingkaran radius pencarian pada peta **Leaflet.js** (misalnya di modal peta `public/js/recap-public.js` atau halaman dashboard).

---

## 2. Lingkungan Pengembangan Mandiri (Tanpa Akses Firebase Produksi)

Karena akses pengelolaan Firebase produksi hanya dipegang oleh Backend & IoT Engineer, Anda dapat mengerjakan dan menguji seluruh fitur Frontend & GIS secara **100% mandiri dan offline di komputer Anda sendiri** melalui **2 tahap mode pengembangan**:

| Tahap | Mode | Kapan Dipakai? | Kebutuhan Tool | Menyentuh Produksi? |
|---|---|---|---|---|
| **Tahap A** | **Mock Data JSON** (`docs/mock-cctv-matches.json`) | Saat mendesain UI kartu CCTV, badge 4 status, dan layout popup Leaflet | Hanya browser & Laravel lokal | **Tidak** |
| **Tahap B** | **Firebase Local Emulator** (`demo-panicbttn2`, `127.0.0.1:9000`) | Saat menguji listener realtime `onValue()`, trigger Cloud Functions + Haversine asli, dan simulasi tombol fisik/aplikasi | Node.js (v18+) + Java JDK (17/21) | **Tidak** |

> **Jaminan Keamanan Produksi:** Konfigurasi `.firebaserc` di repository sudah dikunci ke ID demo **`demo-panicbttn2`**, dan script `seed-emulator.js` memiliki pengaman keras yang menolak host selain `127.0.0.1` / `localhost`. Anda **tidak perlu menjalankan `firebase login`**, tidak perlu akun Google tim, dan tidak membutuhkan file service account / credential apa pun.

---

## 3. Cara Menjalankan Firebase Local Emulator di Komputer Frontend

Konfigurasi Emulator (`firebase.json`, `.firebaserc`, `database.rules.emulator.json`), dataset dummy (`functions/data/cctv-dummy.json`), dan script seeder (`functions/scripts/seed-emulator.js`) **sudah tersedia siap pakai** di repository.

### 3.1 Prasyarat di Komputer Anda
1. **Node.js** (versi 18, 20, 22, atau 24) — cek dengan `node -v`.
2. **Java JDK 17 atau 21** (wajib untuk menjalankan Firebase Realtime Database Emulator) — cek dengan `java -version`.
3. **Tidak perlu** install `firebase-tools` global dan **tidak perlu** `firebase login` (karena `firebase-tools` sudah terpasang lokal di `functions/package.json`).

### 3.2 Langkah Menjalankan Emulator + Seed Data Uji

Buka **2 terminal** (Git Bash / PowerShell / Terminal VS Code) di dalam folder project:

**Terminal 1 — Install dependensi (cukup sekali di awal) & nyalakan Emulator:**
```bash
cd functions
npm install
npm run emulator:start
```
Tunggu hingga muncul tabel status port lokal:
- **Emulator UI (Browser):** `http://127.0.0.1:4000`
- **Realtime Database Emulator:** `http://127.0.0.1:9000` (namespace: `demo-panicbttn2-default-rtdb`)
- **Cloud Functions Emulator:** `http://127.0.0.1:5001`

*(Catatan: Saat pertama kali dijalankan, Firebase CLI otomatis mengunduh file emulator RTDB & UI ke cache lokal Anda — tunggu ~30–60 detik dan pastikan koneksi internet aktif hanya pada unduhan pertama.)*

**Terminal 2 — Isi data awal perangkat IoT ke Emulator lokal:**
```bash
cd functions
npm run emulator:seed
```
Output yang diharapkan:
```text
Seeded panicChannels/TESTER to local RTDB Emulator (http://127.0.0.1:9000, ns=demo-panicbttn2-default-rtdb).
```

### 3.3 Cara Memicu Kejadian Uji dari Emulator UI
1. Buka **http://127.0.0.1:4000/database** di browser (pastikan namespace aktif adalah `demo-panicbttn2-default-rtdb`).
2. Perluas **`panicChannels → TESTER → PB_prototyp`**, ubah `active` dari `false` menjadi **`true`** lalu tekan Enter.
3. Dalam < 1 detik, backend otomatis menjalankan algoritma Haversine terhadap `functions/data/cctv-dummy.json` dan memunculkan node baru:
   `incident_cctv_matches/hw_TESTER_PB_prototyp_<timestamp>` berisi **3 CCTV `online` terdekat** (`CCTV001`, `CCTV002`, `CCTV003`).
4. Untuk menguji kasus `invalid_location`, ubah `panicChannels → TESTER → PB001 → active` menjadi `true` (`PB001` memang belum memiliki koordinat di data uji).
5. Untuk melihat log eksekusi Cloud Functions, buka **http://127.0.0.1:4000/logs**.

---

## 4. Struktur Output JSON Aktual & Mock Data Siap Pakai

### Catatan Penting Sifat Firebase Realtime Database (RTDB)
> Properti bernilai `null` (seperti `report_id: null`, `error_message: null`, `stream_url: null`) atau array kosong `[]` **otomatis tidak disimpan (dihilangkan)** oleh Firebase RTDB. Jadi saat statusnya `no_match`, `invalid_location`, atau `error`, key `matched_cctv` tidak akan muncul di snapshot — selalu gunakan fallback aman (`data.matched_cctv || []`).

### 4.1 File Mock Data Lengkap (`docs/mock-cctv-matches.json`)
Untuk menguji seluruh tampilan UI tanpa menyalakan Emulator terlebih dahulu, sudah disediakan file **`docs/mock-cctv-matches.json`** yang berisi **5 skenario output aktual backend** (tanpa data pribadi & tanpa credential):

| Key `incident_id` di `docs/mock-cctv-matches.json` | `event_source` | `cctv_status` | Kegunaan Uji UI |
|---|---|---|---|
| `hw_TESTER_PB_prototyp_1798601000000` | `hardware` | **`matched`** (3 CCTV) | Uji tombol fisik, 3 marker CCTV + lingkaran 500 m (`CCTV004` offline tereksklusi) |
| `-OKxEmuMobile001` | `mobile` | **`matched`** (3 CCTV) | Uji laporan dari aplikasi mobile (`report_id` terisi) |
| `-OKxEmuWebNoMatch001` | `web` | **`no_match`** (0 CCTV) | Uji lokasi valid di luar radius kamera |
| `hw_TESTER_PB001_1798601300000` | `hardware` | **`invalid_location`** | Uji perangkat tanpa koordinat terdaftar (`error_message` tampil) |
| `hw_TESTER_PB_prototyp_1798601400000` | `hardware` | **`error`** | Uji tampilan fallback saat layanan/API CCTV bermasalah |

### 4.2 Contoh JSON Nyata Hasil Uji Firebase Emulator (`PB_prototyp`, Radius 500 m)

```json
{
  "incident_id": "hw_TESTER_PB_prototyp_1798601000000",
  "event_source": "hardware",
  "device_id": "PB_prototyp",
  "latitude": -7.82501502228707,
  "longitude": 110.36797887323898,
  "timestamp": 1798601000000,
  "matched_at": 1798601000216,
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
      "location": "Area Utara"
    },
    {
      "cctv_id": "CCTV002",
      "name": "CCTV Simulasi Area Timur",
      "latitude": -7.826172282,
      "longitude": 110.36971573,
      "distance_m": 230.58,
      "is_dummy": true,
      "location": "Area Timur"
    },
    {
      "cctv_id": "CCTV003",
      "name": "CCTV Simulasi Area Barat",
      "latitude": -7.822125337,
      "longitude": 110.365630749,
      "distance_m": 412.5,
      "is_dummy": true,
      "location": "Area Barat"
    }
  ]
}
```

---

## 5. Tabel Mapping Field JSON ke Komponen Dashboard

### A. Field Utama (`incident_cctv_matches/{incident_id}`)

| Field JSON | Tipe Data | Selalu Ada? | Komponen Tampilan di Dashboard |
|---|---|---|---|
| `cctv_status` | `string` | Ya | **Badge Status CCTV** (Hijau = `matched`, Abu-abu = `no_match`, Kuning = `invalid_location`, Merah = `error`) |
| `matched_count` | `number` | Ya | **Angka Ringkasan**, misal: `"3 CCTV Terdekat Ditemukan"` |
| `search_radius` | `number` | Ya | **Teks Keterangan Radius** (`"Radius 500 m"`) & ukuran **lingkaran `L.circle`** di Leaflet |
| `latitude`, `longitude` | `number` | Ya (kecuali `invalid_location`) | **Titik pusat lingkaran radius** & lokasi kejadian di peta Leaflet |
| `event_source` | `string` | Ya | **Label Sumber Kejadian**: `"hardware"` → *Tombol Fisik IoT*, `"mobile"` → *Aplikasi Mobile*, `"web"` → *Aplikasi Web* |
| `device_id` | `string` | Opsional | Info ID perangkat IoT (misal `"PB_prototyp"`) |
| `report_id` | `string` | Hanya untuk `mobile`/`web` | Referensi balik ke laporan pada `public_panics/{report_id}` |
| `timestamp` | `number` (ms) | Ya | Waktu kejadian (`new Date(data.timestamp).toLocaleString("id-ID")`) |
| `matched_at` | `number` (ms) | Ya | Waktu selesai pencarian CCTV (opsional untuk info sinkronisasi / latensi) |
| `error_message` | `string` | Hanya saat `invalid_location` / `error` | **Pesan Alert / Keterangan** ketika pencarian gagal atau lokasi tidak valid |
| `matched_cctv` | `array` | Hanya saat `matched` | **List Kartu CCTV** di sidebar modal & sumber koordinat **Marker CCTV di Leaflet** |

### B. Field Setiap Item di `matched_cctv[i]`

| Field JSON | Tipe Data | Selalu Ada? | Komponen Tampilan di Dashboard / Popup Leaflet |
|---|---|---|---|
| `cctv_id` | `string` | Ya | Kode unik kamera (misal badge kecil `CCTV001`) |
| `name` | `string` | Ya | **Judul kartu CCTV** dan **judul popup marker Leaflet** |
| `location` | `string` | Ya | Subjudul area/lokasi kamera (misal `"Area Utara"`) |
| `distance_m` | `number` | Ya | **Label jarak** dari titik kejadian (misal `"141 m"` atau `"1,20 km"`) |
| `latitude`, `longitude` | `number` | Ya | **Koordinat marker Leaflet** (`L.marker([cctv.latitude, cctv.longitude])`) |
| `is_dummy` | `boolean` | Ya | Jika `true`, tampilkan badge **`Data Simulasi`** agar petugas tahu kamera masih data uji |
| `protocol` | `string` | Opsional | Protokol stream kamera (`"HLS"`, `"WEBRTC"`, `"RTMP"`). Jika `"HLS"` atau `"WEBRTC"`, video dapat langsung diputar di browser |
| `stream_url` | `string` | Opsional | Jika `"HLS"` (`.m3u8` dari MediaMTX relay), putar langsung di `<video>` pakai **`hls.js`** (Safari/iOS mendukung native); jika masih `"RTMP"`, tampilkan tombol **Salin URL RTMP** |
| `webrtc_url` | `string` | Opsional | URL WebRTC player MediaMTX (misal `http://<host>:8889/cctv003/`) untuk embed `<iframe>` latensi < 1 detik |

---

## 6. Konfigurasi Aman Dashboard: Mock Data vs Firebase Emulator (Anti-Sentuh Produksi)

> **PERINGATAN KEAMANAN — JANGAN SAMBUNGKAN LANGSUNG KE PRODUKSI:**
> File `public/js/firebase-config.js` pada repository masih menyimpan URL database produksi untuk sistem existing. Saat mengembangkan fitur CCTV di komputer lokal Anda, **jangan pernah menulis atau menguji simulasi ke database produksi**.

### 6.1 Kenapa Harus Memakai Koneksi Emulator Khusus (`demo-panicbttn2-default-rtdb`)?
1. Emulator lokal menjalankan namespace **`demo-panicbttn2-default-rtdb`** pada **`http://127.0.0.1:9000`**.
2. Dengan membuat instance Firebase lokal khusus pengembangan yang mengarah langsung ke `127.0.0.1:9000` dan `projectId: "demo-panicbttn2"` (memakai nilai dummy `"demo-local-only"` tanpa credential asli):
   - **Cocok 100%** dengan namespace yang diisi oleh `npm run emulator:seed` dan ditulis oleh Cloud Functions Emulator.
   - **Mustahil secara teknis bocor ke database produksi**, bahkan jika Anda lupa menyalakan emulator (browser hanya gagal konek ke `127.0.0.1:9000`, tidak pernah mengirim request ke cloud).

### 6.2 Cara Beralih Mudah dari Mock Data → Firebase Emulator

Gunakan satu modul adaptor sederhana di sisi frontend (misalnya `public/js/cctv-client.js` pada branch kerja Anda) yang mendukung **saklar mode (`CCTV_DEV_MODE`)**:
- **`"mock"`** → membaca langsung objek dari `docs/mock-cctv-matches.json` (bisa dites langsung tanpa menyalakan Emulator).
- **`"emulator"`** → membaca realtime dari Firebase RTDB Emulator lokal (`127.0.0.1:9000`, namespace `demo-panicbttn2-default-rtdb`).

Saat kode Anda sudah siap digabungkan oleh Backend Engineer ke tahap produksi nanti, perpindahan ke produksi hanya mengubah **1 bagian sumber `db`** (memakai `db2` dari `public/js/firebase-config.js`) tanpa mengubah kode UI maupun Leaflet sama sekali!

```javascript
import {
  initializeApp,
  getApps,
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import {
  getDatabase,
  connectDatabaseEmulator,
  ref,
  onValue,
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-database.js";

// ============================================================
// SAKLAR MODE PENGEMBANGAN FRONTEND:
//   "mock"     -> pakai JSON statis (tanpa perlu nyalakan emulator)
//   "emulator" -> baca realtime dari Firebase Local Emulator (127.0.0.1:9000)
// ============================================================
const CCTV_DEV_MODE = "mock"; // Ubah ke "emulator" saat emulator sudah berjalan

let emulatorDb = null;
let unsubscribeCctvListener = null;

/**
 * Inisialisasi Firebase Client KHUSUS EMULATOR LOKAL.
 * Tidak memakai credential produksi dan tidak bisa menyentuh database cloud.
 */
function getSafeEmulatorDb() {
  if (emulatorDb) return emulatorDb;

  const isLocalHost =
    window.location.hostname === "127.0.0.1" ||
    window.location.hostname === "localhost";

  if (!isLocalHost) {
    throw new Error("Mode Emulator hanya diizinkan pada localhost / 127.0.0.1.");
  }

  const emuApp =
    getApps().find((a) => a.name === "cctv-local-emulator") ||
    initializeApp(
      {
        apiKey: "demo-local-only",
        projectId: "demo-panicbttn2",
        databaseURL: "http://127.0.0.1:9000/?ns=demo-panicbttn2-default-rtdb",
      },
      "cctv-local-emulator"
    );

  emulatorDb = getDatabase(emuApp);
  connectDatabaseEmulator(emulatorDb, "127.0.0.1", 9000);
  return emulatorDb;
}

/**
 * Normalisasi snapshot agar aman terhadap properti null / array kosong di RTDB.
 */
function parseCctvResult(raw) {
  if (!raw || typeof raw !== "object") {
    return { status: "pending", radius: 500, count: 0, list: [], errorMessage: null };
  }

  const rawList = raw.matched_cctv;
  const list = Array.isArray(rawList)
    ? rawList.filter(Boolean)
    : rawList && typeof rawList === "object"
      ? Object.values(rawList).filter(Boolean)
      : [];

  list.sort((a, b) => Number(a.distance_m) - Number(b.distance_m));

  return {
    status: raw.cctv_status || "error",
    radius: Number(raw.search_radius) || 500,
    count: Number(raw.matched_count ?? list.length),
    latitude: raw.latitude ?? null,
    longitude: raw.longitude ?? null,
    list,
    errorMessage: raw.error_message || null,
  };
}

/**
 * Mendengarkan hasil CCTV untuk satu incident_id.
 * Otomatis menyesuaikan mode "mock" atau "emulator".
 */
export async function listenCctvMatches(incidentId, onUpdate, mockDataMap = null) {
  stopCctvListener();

  if (!incidentId) {
    onUpdate(parseCctvResult(null));
    return;
  }

  // MODE 1: MOCK DATA (cukup salin isi incident_cctv_matches dari docs/mock-cctv-matches.json)
  if (CCTV_DEV_MODE === "mock") {
    const raw = mockDataMap ? mockDataMap[incidentId] : null;
    onUpdate(parseCctvResult(raw));
    return;
  }

  // MODE 2: FIREBASE LOCAL EMULATOR (100% lokal di 127.0.0.1:9000)
  const db = getSafeEmulatorDb();
  const matchRef = ref(db, `incident_cctv_matches/${incidentId}`);

  unsubscribeCctvListener = onValue(
    matchRef,
    (snapshot) => onUpdate(parseCctvResult(snapshot.val())),
    (error) => {
      console.error("Gagal membaca CCTV dari Emulator:", error);
      onUpdate({
        status: "error",
        radius: 500,
        count: 0,
        list: [],
        errorMessage: "Pastikan Firebase Local Emulator sedang berjalan di 127.0.0.1:9000.",
      });
    }
  );
}

/**
 * Wajib dipanggil saat modal lokasi / detail ditutup.
 */
export function stopCctvListener() {
  if (typeof unsubscribeCctvListener === "function") {
    unsubscribeCctvListener();
    unsubscribeCctvListener = null;
  }
}
```

### 6.3 Langkah Cepat Beralih dari Mock ke Emulator
1. **Saat masih di tahap desain UI (`CCTV_DEV_MODE = "mock"`):**
   - Muat data dari `docs/mock-cctv-matches.json` (bisa di-copy sementara sebagai konstanta JS atau di-`fetch` lokal) lalu panggil `listenCctvMatches("hw_TESTER_PB_prototyp_1798601000000", renderAll, mockJson.incident_cctv_matches)`.
   - Ganti ID ke `"-OKxEmuWebNoMatch001"`, `"hw_TESTER_PB001_1798601300000"`, dan `"hw_TESTER_PB_prototyp_1798601400000"` untuk memastikan seluruh 4 tampilan status sudah rapi.
2. **Saat siap uji realtime (`CCTV_DEV_MODE = "emulator"`):**
   - Nyalakan Emulator (`npm run emulator:start`) dan jalankan `npm run emulator:seed` di folder `functions/`.
   - Ubah 1 baris saja: `const CCTV_DEV_MODE = "emulator";`.
   - Aktifkan `PB_prototyp` di `http://127.0.0.1:4000/database`, lalu amati UI dashboard Anda langsung ter-update secara realtime!
3. **Verifikasi Keamanan di Browser (Wajib Cek):**
   - Buka **DevTools (F12) → tab Network**.
   - Pastikan seluruh koneksi RTDB untuk fitur CCTV hanya mengarah ke **`127.0.0.1:9000`** (bukan `*.firebasedatabase.app` atau `*.firebaseio.com`).

---

## 7. Cara Menghubungkan Kejadian dengan `incident_id` yang Tepat

### Skenario 1 — Kejadian dari Aplikasi Mobile / Web (`public_panics`)
- Setiap laporan di `public_panics` sudah punya key unik **`reportId`** (contoh: `-OKxEmuMobile001`).
- Backend memakai **`reportId` yang sama persis** sebagai `incident_id` → baca `incident_cctv_matches/{reportId}`.

### Skenario 2 — Kejadian dari Tombol Fisik IoT (`panicChannels`)
Ketika perangkat pada `panicChannels/{zone}/{deviceKey}` bernilai `active === true`, cek field **`assigned_panic_id`**:
1. **Jika `assigned_panic_id` TERISI:** kejadian berasal dari aplikasi Mobile/Web → gunakan `assigned_panic_id` sebagai `incident_id`.
2. **Jika `assigned_panic_id` KOSONG (`""` / `null`):** ini tombol fisik murni → `incident_id` berbentuk `hw_{zone}_{deviceKey}_{timestamp_ms}` (contoh: `hw_TESTER_PB_prototyp_1798601000000`).

```javascript
function resolveIncidentId({ reportId, zone, deviceKey, deviceData }) {
  if (reportId) return String(reportId).trim();

  const assignedId = String(deviceData?.assigned_panic_id || "").trim();
  if (assignedId) return assignedId;

  const rawTs = Number(deviceData?.last_update || 0);
  const tsMs = rawTs > 0 && rawTs < 1e11 ? rawTs * 1000 : rawTs;
  const safeZone = String(zone || deviceData?.zona || "UNKNOWN").replace(/[.$#[\]/\s]+/g, "_");
  const safeDevice = String(deviceKey || deviceData?.device || "UNKNOWN").replace(/[.$#[\]/\s]+/g, "_");

  return `hw_${safeZone}_${safeDevice}_${tsMs}`;
}
```

---

## 8. Penanganan Status `matched`, `no_match`, `invalid_location`, dan `error`

| Status | Kapan Terjadi? | Warna Badge | Pesan UI yang Disarankan | Aksi di Peta Leaflet |
|---|---|---|---|---|
| `pending` *(node belum ada)* | Laporan baru masuk (< 1 detik), backend sedang menghitung | Biru / Abu (spinner) | *"Sedang mencari CCTV terdekat..."* | Tampilkan marker titik kejadian saja dulu |
| `matched` | Ditemukan ≥ 1 CCTV `online` dalam radius | **Hijau** | *"Ditemukan `X` CCTV online dalam radius `500` m"* | Gambar **lingkaran radius** + **marker semua CCTV** + auto-zoom (`fitBounds`) |
| `no_match` | Lokasi valid, tidak ada CCTV `online` dalam radius | **Abu-abu / Netral** | *"Tidak ada CCTV online dalam radius `500` m dari lokasi kejadian."* | Gambar lingkaran radius tanpa marker CCTV |
| `invalid_location` | Koordinat kosong, `null`, `(0, 0)`, atau di luar batas WGS84 (misal `PB001`) | **Kuning / Warning** | *"Lokasi kejadian tidak valid untuk pencarian CCTV."* | Jangan plot marker CCTV; tampilkan info dari `errorMessage` |
| `error` | Sumber data CCTV gagal dibaca / timeout | **Merah / Info** | *"Pencarian CCTV sedang terkendala. Data laporan utama tetap aman."* | Jangan menghentikan fungsi modal laporan utama |

```javascript
function formatDistance(distanceM) {
  const meters = Number(distanceM);
  if (!Number.isFinite(meters)) return "-";
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

function renderCctvStatusBox(containerEl, result) {
  if (!containerEl) return;

  if (result.status === "pending") {
    containerEl.innerHTML = `<div class="cctv-badge badge-loading">Mencari CCTV terdekat...</div>`;
    return;
  }
  if (result.status === "no_match") {
    containerEl.innerHTML = `<div class="cctv-badge badge-neutral">Tidak ada CCTV online dalam radius ${result.radius} m.</div>`;
    return;
  }
  if (result.status === "invalid_location") {
    containerEl.innerHTML = `<div class="cctv-badge badge-warning">Koordinat lokasi tidak valid untuk pencarian CCTV.</div>`;
    return;
  }
  if (result.status === "error") {
    containerEl.innerHTML = `<div class="cctv-badge badge-error">Layanan pencarian CCTV sedang terkendala.</div>`;
    return;
  }

  const itemsHtml = result.list
    .map((cctv, index) => {
      const dummyTag = cctv.is_dummy ? `<span class="tag-dummy">Simulasi</span>` : "";
      const isRtmp = String(cctv.protocol || "").toUpperCase() === "RTMP" || String(cctv.stream_url || "").startsWith("rtmp://");
      const streamLink = !cctv.stream_url
        ? `<span class="text-muted">Stream belum tersedia</span>`
        : isRtmp
          ? `<button type="button" class="btn-copy-rtmp" onclick="navigator.clipboard?.writeText('${escapeHtml(cctv.stream_url)}')">Salin URL RTMP (PotPlayer/VLC)</button>`
          : `<a href="${escapeHtml(cctv.stream_url)}" target="_blank" rel="noopener">Lihat Stream</a>`;

      return `
        <div class="cctv-item" data-lat="${cctv.latitude}" data-lng="${cctv.longitude}">
          <strong>#${index + 1} ${escapeHtml(cctv.name)}</strong> ${dummyTag}
          <div>${escapeHtml(cctv.cctv_id)} • ${escapeHtml(cctv.location)} • <b>${formatDistance(cctv.distance_m)}</b></div>
          <div>${streamLink}</div>
        </div>
      `;
    })
    .join("");

  containerEl.innerHTML = `
    <div class="cctv-badge badge-success">Ditemukan ${result.count} CCTV terdekat (radius ${result.radius} m)</div>
    <div class="cctv-list">${itemsHtml}</div>
  `;
}
```

---

## 9. Marker CCTV, Lingkaran Radius & Jarak di Peta Leaflet.js

Halaman `resources/views/recap-public/index.blade.php` sudah memuat **Leaflet `1.9.4`** dan **Font Awesome 6**, serta `public/js/recap-public.js` sudah memiliki variabel `leafletMap`. Simpan seluruh marker CCTV dan lingkaran radius dalam satu **`L.layerGroup()`** agar mudah dibersihkan setiap berganti laporan:

```javascript
let cctvLayerGroup = null;

function renderCctvOnLeafletMap(map, incidentLat, incidentLng, result) {
  if (!map || typeof L === "undefined") return;

  if (!cctvLayerGroup) {
    cctvLayerGroup = L.layerGroup().addTo(map);
  } else {
    cctvLayerGroup.clearLayers();
  }

  if (
    result.status === "invalid_location" ||
    !Number.isFinite(Number(incidentLat)) ||
    !Number.isFinite(Number(incidentLng))
  ) {
    return;
  }

  const origin = [Number(incidentLat), Number(incidentLng)];

  if (result.status === "matched" || result.status === "no_match") {
    L.circle(origin, {
      radius: result.radius,
      color: "#2563eb",
      fillColor: "#3b82f6",
      fillOpacity: 0.08,
      weight: 1.5,
      dashArray: "6 4",
    }).addTo(cctvLayerGroup);
  }

  if (result.status !== "matched" || result.list.length === 0) return;

  const cctvIcon = L.divIcon({
    className: "custom-cctv-marker",
    html: `<div style="width:28px;height:28px;background:#2563eb;color:#fff;border:2px solid #fff;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;"><i class="fa-solid fa-video"></i></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });

  const boundsPoints = [origin];
  result.list.forEach((cctv, index) => {
    const pos = [Number(cctv.latitude), Number(cctv.longitude)];
    boundsPoints.push(pos);

    const dummyBadge = cctv.is_dummy
      ? `<span style="background:#fef3c7;color:#92400e;padding:2px 6px;border-radius:4px;font-size:11px;">Data Simulasi</span>`
      : "";

    const popupHtml = `
      <div style="min-width:180px;">
        <strong>#${index + 1} ${escapeHtml(cctv.name)}</strong><br>
        <small>ID: ${escapeHtml(cctv.cctv_id)} • ${escapeHtml(cctv.location)}</small><br>
        <span>Jarak: <strong>${formatDistance(cctv.distance_m)}</strong></span><br>
        ${dummyBadge}
      </div>
    `;
    L.marker(pos, { icon: cctvIcon }).bindPopup(popupHtml).addTo(cctvLayerGroup);
  });

  map.fitBounds(L.latLngBounds(boundsPoints), { padding: [36, 36], maxZoom: 17 });
}
```

> **Catatan GIS Dataset Simulasi:** Pada dataset CCTV dummy existing, beberapa label teks `location` (misal *"Area Tenggara"* pada `CCTV005` atau *"Area Barat Daya"* pada `CCTV006`) berbeda dengan arah kompas geometris aktual koordinatnya. Selalu gunakan nilai numerik `latitude` dan `longitude` untuk posisi marker.

---

## 10. Checklist Keamanan & Integrasi Mandiri Frontend

1. **Jangan mengubah `.firebaserc`** (`demo-panicbttn2`) dan **jangan menjalankan `firebase deploy`**.
2. **Jangan menulis data uji ke database produksi** — selalu kembangkan di mode `"mock"` (`docs/mock-cctv-matches.json`) atau mode `"emulator"` (`127.0.0.1:9000`).
3. **Verifikasi DevTools Network (F12)** sebelum menguji: pastikan koneksi CCTV hanya menuju `127.0.0.1:9000`.
4. **Gunakan `resolveIncidentId()`** untuk membedakan laporan `public_panics` dan tombol fisik `panicChannels`.
5. **Panggil `stopCctvListener()`** setiap kali modal ditutup agar tidak terjadi kebocoran memori/listener.
6. **Tangani semua 5 state UI** (`pending`, `matched`, `no_match`, `invalid_location`, `error`) serta bungkus teks popup dengan `escapeHtml()`.
7. **Saat fitur Frontend selesai diuji di Emulator**, serahkan pull request / perubahan UI ke Lead Backend & IoT Engineer untuk disambungkan secara aman ke lingkungan staging/produksi.
