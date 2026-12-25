# xCloud Native Codec v1.4.2

Ekstensi Chromium Manifest V3 untuk mengoptimalkan Xbox Cloud Gaming (`xbox.com/play`) pada browser Android (Kiwi Browser, Edge Canary, Lemur) maupun Desktop (Chrome, Edge, Brave).

## Fitur Utama v1.4.2
- **Stream & Codec Control**: Prioritas codec (`Auto`, `H.264` High/Main/Baseline, `HEVC/H.265`, `AV1`, `VP9`) dengan pengurutan SDP yang menjaga pasangan `RTX`, kontrol bitrate (`Auto` atau `5–50 Mbps`), adaptive bitrate, kunci `1080p` (`MediaCapabilities` + header `x-ms-device-info`), target FPS (`30 / 60`), dan jitter buffer (`low_latency / balanced / stable / auto`).
- **Pipeline WebGL2-First (1-Pass & 2-Pass FBO)**:
  - Prioritas WebGL2 (GLSL ES 3.00) dengan *true fallback* ke WebGL1 (GLSL ES 1.00).
  - Shader **Catmull-Rom** (5-tap), **EASU Lite**, dan **Bilinear** + penajaman **RCAS** anti-ringing.
  - Default **Single-Pass** hemat GPU mobile, atau matikan untuk mode **2-Pass FBO** (pelepasan VRAM FBO otomatis saat kembali ke 1-Pass).
  - Default `maxPixels`: **2.592.000 piksel** (`2400×1080 FHD+`), opsi `720p`, `1080p`, `FHD+`, `Native`.
  - **Watchdog Anti-1FPS 3 Tahap**: `2-Pass` → `1-Pass` → `Bilinear 720p` → `Native`, dengan reset otomatis saat setting diubah dan tombol **Retry WebGL**.
- **Fullscreen Fit & Warna di Shader**:
  - Mode skala layar: **Contain**, **Cover (Crop Penuh)**, dan **Fill (Stretch Layar 20:9)**.
  - Profil warna: **Auto**, **Normal**, **Clarity**, **Terang Malam** (angkat bayangan gelap), dan **Vivid**.
- **Statistics HUD, Zen Mode & Quick Toggle Center**:
  - Kartu statistik lengkap (`–` ringkas 1 baris, `×` sembunyikan), pilihan posisi 4 sudut, slider opasitas `25%–100%`.
  - **Zen Mode** penuh (sembunyikan header/footer Xbox + HUD, redupkan FAB).
  - **Quick Drawer** (Shadow DOM, Zero-Blur) lengkap dengan **Zero-Blur Perf**, **Anti-Zoom/Kunci Sentuh**, **Wake Lock**, Mute, Fullscreen, Stream, WebGL, HUD, UA, dan Region Bypass.
- **UA Spoofing & Region Bypass**:
  - `Samsung Tizen 8.0`, `Samsung Tizen 7.0`, `Edge Desktop (Win10)`, atau `Off` — sinkron di HTTP header (DNR + Client Hints) **dan** sisi JavaScript (`navigator.userAgent`, `userAgentData`, `x-ms-device-info`).
  - Bypass Region (`X-Forwarded-For`) preset `SG`, `JP`, `KR`, `US`, `UK`, `AU`, `BR`, atau IPv4 kustom.

## Cara Instalasi
### Android (Kiwi Browser / browser Chromium yang mendukung ekstensi)
1. Buka halaman **Extensions** → aktifkan **Developer mode**.
2. Pilih `+ (from .zip/.crx/.user.js)` lalu pilih **`xcloud-native-codec-v1.4.2.zip`** (`manifest.json` berada langsung di root arsip).
3. Jika browser memerlukan folder ekstrak, ekstrak isi `.zip` ke satu folder lalu pilih **Load unpacked**.
4. Buka `https://www.xbox.com/play` (refresh halaman setelah mengubah UA Spoof atau Region Bypass).

### Desktop (Chrome / Edge / Brave)
1. Ekstrak **`xcloud-native-codec-v1.4.2.zip`** ke satu folder.
2. Buka `chrome://extensions` atau `edge://extensions` → aktifkan **Developer mode**.
3. Klik **Load unpacked** → pilih folder hasil ekstrak.

## Shortcut Keyboard
- `Alt+H` — Zen Mode (sembunyikan header/footer Xbox & HUD)
- `Alt+S` — Tampilkan / sembunyikan Statistics HUD
- `Alt+C` — Beralih HUD Lengkap ↔ Ringkas (1 baris)
- `Alt+U` — Aktif / nonaktifkan WebGL Upscaler
- `Alt+Z` — Aktif / nonaktifkan Zero-Blur Performance Boost
- `Alt+F` — Fullscreen / keluar Fullscreen
- `Alt+M` — Mute / Unmute audio stream
- `Alt+Q` — Buka / tutup Quick Drawer
- `Esc` — Tutup Quick Drawer
