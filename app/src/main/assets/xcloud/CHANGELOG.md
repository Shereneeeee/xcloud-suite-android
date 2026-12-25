# Changelog — xCloud Native Codec

## v1.4.2 (2026-12-24)
### Perbaikan Bug & Pemulihan Fitur
- **Pemulihan Fullscreen Mode (`Contain` / `Cover` / `Fill / Stretch`)**: `syncCanvasBounds()` tidak lagi mengunci `object-fit: contain` secara *hardcode*. Layar HP 20:9 kini bisa memilih **Fill (Stretch)** tanpa bar hitam atau **Cover (Crop)** menggunakan `u_uvScale` langsung di vertex shader, serta fallback CSS `object-fit` untuk `<video>` native.
- **Pemulihan Statistics HUD Lengkap & Zen Mode Penuh**: menambahkan kembali kartu statistik lengkap (`Codec`, badge `HW/SW`, `Resolusi`, `FPS / GL FPS`, `Bitrate`, `RTT`, `Jitter`, `Loss%`, `Dropped`, `Backend`, `1P/2P`, `Warna`, `Fit`) dengan tombol mini `–` (ciutkan ke strip 1 baris) dan `×` (sembunyikan), pilihan posisi 4 sudut, slider opasitas (`25%–100%`), serta **Zen Mode penuh** yang menyembunyikan header/footer Xbox sekaligus HUD dan meredupkan FAB.
- **True WebGL2 → WebGL1 Fallback & Optimasi Upload Tekstur**: `initPipeline()` kini membuat elemen `<canvas>` baru per percobaan konteks sehingga jika WebGL2 gagal kompilasi/link shader, ekstensi benar-benar jatuh ke WebGL1 (bukan langsung ke Native/hitam). Menambahkan `UNPACK_FLIP_Y_WEBGL = false`, `UNPACK_PREMULTIPLY_ALPHA_WEBGL = false`, dan `UNPACK_COLORSPACE_CONVERSION_WEBGL = NONE`, serta pelepasan VRAM FBO otomatis saat kembali ke mode Single-Pass.
- **Perbaikan Status Backend & Watchdog Anti-1FPS 3 Tahap**: `renderBackend` kini menampilkan `Native` dengan akurat saat upscaler `off`, ekstensi mati, atau terkena *bypass*. Watchdog bekerja bertingkat: `2-Pass` → `1-Pass` → `Bilinear Single-Pass 720p` → `Native`, dan otomatis direset setiap kali pengguna mengubah shader, mode pass, `maxPixels`, atau backend WebGL secara manual.
- **Redraw Instan pada Frame Statis/Jeda**: perubahan shader, sharpness, mode pass, warna, dan rasio layar langsung memicu `renderFrame()` tanpa menunggu frame video baru.
- **Spoof Samsung Tizen (`8.0` / `7.0`) & `x-ms-device-info` Sisi JS**: selain aturan HTTP DNR di `background.js`, `inject.js` kini ikut menambal `navigator.userAgent`, `navigator.userAgentData`, serta header `x-ms-device-info` di `fetch` dan `XMLHttpRequest` secara sinkron di `document_start`.
- **Profil Warna di Shader (`Auto`, `Normal`, `Clarity`, `Terang Malam`, `Vivid`)**: diterapkan langsung di pass akhir WebGL (tanpa beban CSS `filter` ganda) dan otomatis fallback ke CSS `filter` pada `<video>` saat mode Native.
- **Kontrol Mobile & Shortcut Keyboard**: memulihkan **Anti-Zoom / Kunci Sentuh** (`lockTouchGestures`), **Layar Tetap Nyala** (`Wake Lock`), serta shortcut keyboard `Alt+H/S/C/U/Z/F/M/Q` dan `Esc`.
- **Validasi IPv4 & Match Pattern `manifest.json`**: `isValidIPv4()` kini menolak `0.0.0.0`, `255.255.255.255`, `0.x.x.x`, dan loopback `127.x.x.x`; pola URL `manifest.json` kini mencakup domain polos `xbox.com`, `xboxlive.com`, dan `gamepass.com`.
- **Aktivasi Fullscreen Lebih Andal**: `requestFullscreen()` pada tombol Quick Drawer dipanggil langsung dari event klik *Shadow DOM* untuk menjaga token *user gesture* browser.

## v1.4.1 (2026-12-24)
- Batas `maxPixels` mobile ditingkatkan ke `2.592.000` px (`FHD+ 2400×1080`).
- Prioritas WebGL2 dengan fallback WebGL1 otomatis & `u_flipY` multi-pass fix.
- Kontrol codec/bitrate/resolusi/jitter buffer langsung di Quick Drawer & `syncQueue` serial DNR.
