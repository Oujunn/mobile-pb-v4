# Media Relay CCTV (`RTMP` → `HLS` & `WebRTC` Lintas Platform)

Layanan relay ringan berbasis **MediaMTX** agar stream CCTV berprotokol `RTMP` dapat diputar **langsung di browser Dashboard Petugas** pada **Windows, Linux, macOS, Android, maupun iOS** tanpa memerlukan aplikasi desktop (seperti PotPlayer/VLC).

---

## Mengapa Pakai MediaMTX?
- **Lintas OS (Cross-Platform):** Berjalan identik di **Linux VPS**, **Docker**, **macOS**, dan **Windows** memakai 1 file konfigurasi yang sama (`mediamtx.local.yml`).
- **Hemat Bandwidth (`sourceOnDemand: yes`):** Hanya menarik stream RTMP dari server ATCS saat ada petugas yang membuka live view di dashboard, lalu otomatis menutup koneksi 30 detik setelah tidak ditonton.
- **Universal di Semua Browser:**
  - **HLS (`:8888/{cam}/index.m3u8`):** Diputar lewat `<video>` + `hls.js` di Chrome/Edge/Firefox/Android, dan native di Safari/iOS.
  - **WebRTC (`:8889/{cam}`):** Latensi ultra-rendah (< 1 detik), bisa langsung di-embed via `<iframe>`.
- **Aman untuk Repository Publik:** File `mediamtx.local.yml` dan binary `mediamtx` masuk `.gitignore` sehingga URL RTMP asli tidak ikut ter-commit ke GitHub.

---

## Cara Menjalankan di Berbagai Platform

### 1. Persiapan Konfigurasi (Semua OS)
Salin template konfigurasi dan isi URL RTMP asli secara lokal:
```bash
cd media-relay
cp mediamtx.example.yml mediamtx.local.yml
```

### 2. Opsi A — Docker Compose (Disarankan untuk Server Linux / VPS / macOS / Windows Docker)
```bash
cd media-relay
docker compose up -d
```

### 3. Opsi B — Server Linux Native (Tanpa Docker)
```bash
# Unduh rilis Linux amd64 dari https://github.com/bluenviron/mediamtx/releases
tar -xzf mediamtx_*_linux_amd64.tar.gz mediamtx
./mediamtx mediamtx.local.yml
```

### 4. Opsi C — macOS
```bash
brew install mediamtx
mediamtx mediamtx.local.yml
```

### 5. Opsi D — Windows Lokal (Untuk Development & Demo Laptop)
```powershell
cd media-relay
.\mediamtx.exe mediamtx.local.yml
```

---

## Endpoint Pemutaran untuk Dashboard Petugas

| Kamera | HLS (`.m3u8` untuk `<video>` + `hls.js`) | WebRTC (Built-in Player / `<iframe>`) |
|---|---|---|
| `CCTV001` (Jogokariyan Selatan) | `http://<HOST_RELAY>:8888/cctv001/index.m3u8` | `http://<HOST_RELAY>:8889/cctv001` |
| `CCTV002` (FM Noto McDonalds) | `http://<HOST_RELAY>:8888/cctv002/index.m3u8` | `http://<HOST_RELAY>:8889/cctv002` |
| `CCTV003` (Gondomanan) | `http://<HOST_RELAY>:8888/cctv003/index.m3u8` | `http://<HOST_RELAY>:8889/cctv003` |

- Saat pengujian di laptop sendiri: `<HOST_RELAY>` = `127.0.0.1`.
- Saat dibuka dari HP/laptop petugas lain di Wi-Fi posko yang sama: `<HOST_RELAY>` = IP LAN laptop/server posko (misal `192.168.1.10`).
- Saat deploy ke VPS Linux (HTTPS): gunakan reverse proxy Nginx/Caddy menuju port `8888`/`8889` agar bebas error *Mixed Content* pada situs HTTPS.
