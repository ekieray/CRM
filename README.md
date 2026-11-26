# WA Blaster

Dashboard web untuk kirim pesan template massal via WhatsApp Business Cloud API. Tanpa dependensi, cukup Node 18+.

## Persiapan
1. Buat app di https://developers.facebook.com, tambahkan produk WhatsApp, lalu catat **Phone Number ID** dan buat **access token permanen** (System User).
2. Buat dan ajukan **template pesan** di WhatsApp Manager sampai berstatus Approved.
3. `cp .env.example .env`, lalu isi `WA_TOKEN` dan `WA_PHONE_ID`.

## Jalankan
    node server.js
Buka http://localhost:3000

## Format CSV
    phone,nama,kode
    081234567890,Budi,PROMO10
Template `Halo {{1}}, kode Anda {{2}}` -> centang kolom `nama` lalu `kode` (urutan klik = urutan variabel).

## Webhook (status dibaca + opt-out otomatis)
Deploy ke server ber-HTTPS, lalu di dashboard Meta set Callback URL `https://domain-anda/webhook` dan Verify Token sama dengan `VERIFY_TOKEN`, subscribe ke `messages`. Isi `APP_PASSWORD` agar dashboard tidak terbuka untuk umum (webhook tetap bisa diakses Meta).

## Catatan
- Kirim hanya ke kontak yang sudah opt-in. Sediakan cara berhenti (balas STOP).
- Data kampanye dan opt-out tersimpan di `data.json`.

## Preview lewat GitHub Codespaces (mode demo)
Di repo GitHub: **Code > Codespaces > Create codespace**. Server otomatis jalan dengan `DEMO_MODE=1` dan tab preview terbuka sendiri. Pesan hanya disimulasikan, jadi aman dicoba tanpa token.

## Deploy dari GitHub ke Render
Render > New > Blueprint > pilih repo ini. Isi `WA_TOKEN` dan `WA_PHONE_ID`. `APP_PASSWORD` dan `VERIFY_TOKEN` dibuat otomatis. Setiap push ke GitHub akan deploy ulang. Catatan: disk paket gratis tidak permanen, jadi `data.json` (riwayat dan opt-out) bisa hilang saat restart.
