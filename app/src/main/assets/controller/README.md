# Always-On Xbox Controller (v1.0.3)

Ekstensi browser **Manifest V3** overlay virtual **Xbox Controller** bergaya modern **Xbox Series X|S** dengan optimasi performa **Zero-Blur Decoder Boost** untuk streaming game cloud (Xbox Cloud Gaming / GeForce NOW / YouTube) serta perangkat Android.

## Pembaruan Utama v1.0.3

### Perbaikan Performa Decoder & Emulasi
- **Zero-Blur Mode (Default ON):** Menghapus `backdrop-filter: blur(...)` di atas elemen `<video>` hasil hardware decoding sehingga Chromium tidak melakukan *readback* texture GPU atau memutus *hardware video overlay*.
- **Tanpa Layer Opacity Full-Viewport:** `.xvc-layer` tetap `opacity: 1` sehingga browser tidak membuat buffer offscreen 100vw×100vh di atas video. Opasitas hanya diterapkan per kontrol kecil.
- **GPU Compositor `translate3d()` + `rAF` Coalescing:** Semua pergerakan analog stick dan drag tombol memakai `translate3d()` tanpa mutasi `left`/`top` (bebas *layout thrashing*), menggabungkan input sentuh 120–240Hz ke 1 update per frame.
- **Tanpa `setInterval` Polling:** Pemasangan ulang DOM cukup memakai `MutationObserver` ringan dan event `fullscreenchange`.
- **Single-Hop `postMessage` & Delta Decoding:** Menghilangkan *double-broadcast* ke iframe serta mencegah spam pesan bila nilai tombol/axis tidak berubah.
- **Object Pooling di `gamepad-emulator.js`:** Menggunakan *pre-allocated frozen Button pool*, `Float32Array`, dan pembacaan langsung `nativeGetGamepads()` tanpa `Array.from()` di hot-path.

### Pembaruan Tema Modern
- **4 Tema Siap Pakai** di popup: **Obsidian Neon** (default), **Carbon Stealth**, **Arctic Frost**, dan **Cyber Indigo**.
- Geometri kontrol baru: **LT/RT** meruncing, **LB/RB** berkontur asimetris, **D-Pad** oktagonal faceted SVG, **Analog Ring** dengan *cardinal tick marks* + *concave cap*, dan **ABXY** *domed jewel disc*.
- Popup dashboard baru dengan pemilih tema 4 warna, panel **Performa Decoder**, dan *slider* modern dengan track progress emerald.

## Cara Update / Pemasangan
> Hapus atau nonaktifkan versi sebelumnya (`v1.0.1` / `v1.0.2`) di `chrome://extensions` agar tidak muncul dua overlay bersamaan.

1. Ekstrak `always-on-xbox-controller-v1.0.3.zip` (PC) atau impor langsung file `.zip` (browser Chromium Android pendukung ekstensi) dengan **Developer mode** aktif.
2. Muat ulang (Refresh) halaman game atau `hardwaretester.com/gamepad`.
