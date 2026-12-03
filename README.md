# T-Step Lab — Sistem Kas Laundry Sepatu

Aplikasi web sederhana untuk mengelola operasional laundry sepatu: pencatatan pesanan, antrean pengerjaan, pembayaran, buku kas, dan jurnal umum. Frontend dibuat dengan HTML, CSS, dan JavaScript; backend menggunakan Node.js; penyimpanan data menggunakan Supabase dengan PostgreSQL.

## Fitur

- Login terpisah untuk Admin dan Owner.
- Pencatatan pesanan untuk satu atau beberapa pasang sepatu, termasuk layanan, jenis/bahan, merek, dan ukuran per pasang.
- Antrean dan pembaruan status pengerjaan hingga pengantaran.
- Perhitungan tarif serta status pembayaran pesanan.
- Buku kas untuk pemasukan pembayaran dan pengeluaran operasional.
- Jurnal umum yang dibentuk dari transaksi.
- Pengaturan katalog layanan dan tarif berdasarkan jenis sepatu.
- Opsi pelanggan mengantar sepatu ke toko, meminta jemput-antar, atau meminta pengantaran setelah pesanan siap.

### Aturan pembayaran dan pengantaran

- Sepatu yang diantar pelanggan ke toko: pembayaran awal minimal 70% dari tarif setiap pasang.
- Permintaan antar oleh karyawan: biaya tetap Rp5.000 per pesanan, bukan per pasang.
- Layanan jemput dari rumah dan antar kembali oleh karyawan: pembayaran harus lunas 100% sebelum penjemputan.
- Permintaan antar setelah pesanan siap dikenai tambahan Rp5.000. Sisa tagihan termasuk biaya antar harus dibayar lunas melalui QRIS sebelum status pengantaran dapat dimulai.

## Teknologi

- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Node.js (modul bawaan; tidak memerlukan `package.json`)
- **Database:** Supabase PostgreSQL
- **Diagram ERD:** SVG, ditampilkan langsung di bawah

## ERD (Entity Relationship Diagram)

Diagram berikut menggambarkan empat tabel utama yang benar-benar diterapkan pada PostgreSQL. Diagram disertakan sebagai SVG agar tampil langsung pada README GitHub.

![ERD Sistem Kas Laundry Sepatu T-Step Lab](ERD.svg)

**Ringkasan relasi:** satu pelanggan dapat memiliki banyak pesanan; satu layanan dapat menjadi layanan utama pada banyak pesanan; satu pesanan dapat memiliki banyak pembayaran. Pengeluaran operasional juga tersimpan pada `payments`, dengan `order_id` kosong dan tipe transaksi `expense`.

> **Catatan model multi-pasang:** ERD di atas menampilkan tabel fisik yang ada. Rincian beberapa pasang sepatu serta metadata logistik disimpan aplikasi dalam payload pada `orders.notes`, bukan pada tabel `order_items` terpisah. Struktur SQL lengkap tersedia di [`backend/schema.sql`](backend/schema.sql).

## Struktur folder

```text
T-Step-Lab-App/
├── backend/
│   ├── app.js                 # Server HTTP dan API
│   ├── schema.sql             # Skema PostgreSQL untuk Supabase
│   └── .env                   # Konfigurasi lokal; jangan unggah ke GitHub
├── frontend/
│   ├── index.html
│   ├── config.js              # URL API; diisi workflow GitHub Pages
│   ├── app.js
│   └── styles.css
├── .github/workflows/
│   └── deploy-pages.yml       # Deployment frontend GitHub Pages
├── render.yaml                # Deployment backend Node.js
├── ERD.svg                    # Diagram relasi basis data
├── Buka T-Step Lab.bat        # Menjalankan server dan membuka browser di Windows
└── README.md
```

## Deployment GitHub Pages + Supabase Edge Functions

GitHub Pages melayani frontend statis, sementara API berjalan sebagai Supabase Edge Function. Jalur ini tidak memerlukan Render. Fungsi `supabase/functions/t-step-api/index.js` memakai key server hanya di environment Supabase; frontend memakai Publishable key yang memang ditujukan untuk browser.

> **Penting:** jangan unggah file `.env` atau Secret key ke GitHub. Jika secret pernah masuk ke repository publik, cabut/rotasi secret tersebut segera. Menghapus file dari commit terbaru tidak menghapusnya dari riwayat commit.

1. Pastikan project Supabase memiliki skema dari [`backend/schema.sql`](backend/schema.sql), dijalankan melalui **SQL Editor**.
2. Dari halaman project Supabase, buka **Edge Functions → Deploy a new function**. Buat fungsi bernama `t-step-api`, lalu masukkan kode dari [`supabase/functions/t-step-api/index.js`](supabase/functions/t-step-api/index.js) dan deploy. Atur fungsi agar JWT gateway verification dinonaktifkan; endpoint login memvalidasi sesi bertanda tangan di dalam fungsi. CORS dan autentikasi sesi tetap diperiksa oleh kode fungsi.
3. Di pengaturan **Edge Function Secrets**, masukkan Secret key Supabase yang aktif sebagai `SUPABASE_SECRET_KEY`, lalu masukkan `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `OWNER_USERNAME`, dan `OWNER_PASSWORD` sesuai akun yang Anda pilih. Nilai ini hanya disimpan di Supabase, bukan GitHub, frontend, atau chat. `SUPABASE_URL` tersedia otomatis. Jika tersedia, fungsi dapat memakai `SUPABASE_SERVICE_ROLE_KEY` runtime; selain itu gunakan `SUPABASE_SECRET_KEY` yang diatur di sini. `TSTEP_SESSION_SECRET` opsional; jika tidak diatur, fungsi menandatangani sesi memakai key server.
4. Uji `https://lxxeaitztvaocxtfvtzf.supabase.co/functions/v1/t-step-api/health`. Hasil yang benar adalah HTTP 200 dengan `"database":"connected"`.
5. Di GitHub buka **Settings → Pages**, atur **Build and deployment → Source** menjadi **GitHub Actions**, lalu pastikan file [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml) tersedia di branch `main`.
6. Pastikan file frontend berada di folder `frontend/` dan kode fungsi berada di `supabase/functions/t-step-api/`—jangan ratakan/hilangkan struktur folder saat mengunggah. Jalankan workflow **Deploy T-Step Lab to GitHub Pages** dari tab **Actions**.
7. Setelah workflow hijau, buka kembali GitHub Pages dengan refresh paksa **Ctrl+F5**. Status koneksi baru akan berubah menjadi tersambung jika pemeriksaan `/health` berhasil.

Konfigurasi URL fungsi dan Publishable key untuk project ini berada di [`frontend/config.js`](frontend/config.js). Publishable key boleh digunakan browser; Secret key dan password akun hanya boleh disimpan sebagai Supabase Function Secrets.

## Persiapan lokal

1. Pasang Node.js LTS pada komputer.
2. Buat atau pilih project di [Supabase](https://supabase.com/).
3. Buka **Supabase Dashboard → SQL Editor**, lalu jalankan seluruh isi [`backend/schema.sql`](backend/schema.sql).
4. Buat file lokal `backend/.env` dengan konfigurasi berikut:

   ```dotenv
   SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
   SUPABASE_SECRET_KEY=YOUR_SUPABASE_SECRET_KEY
   PORT=3000
   ```

   Gunakan **Secret key** Supabase (diawali `sb_secret_`) atau `service_role` key lama di backend. **Publishable key (`sb_publishable_`) tidak dapat menggantikan key backend ini.** Jangan gunakan Secret key di frontend, jangan menaruh nilainya di README, dan jangan commit file `.env`.

5. Jalankan aplikasi:
   - **Windows:** klik dua kali `Buka T-Step Lab.bat`.
   - **Terminal:** dari folder proyek, jalankan `node backend\app.js`.
6. Buka https://tiaramelanyy08-code.github.io/T-Step-Lab-App/.

Backend juga mengenali variabel `SUPABASE_SERVICE_ROLE_KEY`. `SUPABASE_URL` wajib menunjuk ke project yang benar. `PORT` dapat dibiarkan menggunakan nilai bawaan `3000`.

## Akun aplikasi

Akun demo Admin dan Owner tersedia untuk menjalankan backend lokal. Saat `NODE_ENV=production`, backend tidak memakai akun demo: isi `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `OWNER_USERNAME`, dan `OWNER_PASSWORD` melalui environment hosting.

## Dokumentasi skema dan ERD

Skema PostgreSQL lengkap untuk tabel `customers`, `services`, `orders`, dan `payments`, termasuk constraint, indeks, serta fungsi RPC tersedia di:

- [SQL skema Supabase](backend/schema.sql)

**Catatan model:** detail beberapa pasang sepatu dan sebagian metadata pengantaran saat ini disimpan dalam metadata terenkode di `orders.notes`, bukan sebagai tabel `order_items` terpisah. Karena itu, ERD menggambarkan relasi tabel yang benar-benar ada di database, bukan struktur internal payload tersebut.

## Keamanan sebelum publikasi

- Pastikan `backend/.env` dan file konfigurasi lokal tidak masuk ke commit.
- Jangan menaruh Supabase Secret/service-role key di frontend, README, screenshot, atau riwayat commit.
- Publishable key boleh digunakan browser. Secret/service-role key hanya disimpan sebagai Supabase Function Secret dan tidak boleh dikirim ke browser.
- Jika Secret/service-role key pernah terunggah atau terbagi, segera rotasi di Supabase dan perbarui Supabase Function Secrets serta `backend/.env` lokal.
- Ganti akun demo yang didefinisikan di backend sebelum publikasi atau deployment. Untuk produksi, gunakan autentikasi yang sesuai, penyimpanan password yang di-hash, HTTPS, dan pengelolaan secret di lingkungan server.
- RLS aktif pada tabel Supabase. Aplikasi mengakses basis data melalui backend; jangan memberikan akses key server kepada browser.

## Pengembangan

Frontend disajikan langsung oleh server Node.js dari folder `frontend`. Perubahan antarmuka dapat diuji dengan memuat ulang browser. Perubahan backend memerlukan server dimulai ulang. Pemeriksaan sintaks JavaScript dapat dijalankan dengan:

```text
node --check frontend\app.js
node --check backend\app.js
```
