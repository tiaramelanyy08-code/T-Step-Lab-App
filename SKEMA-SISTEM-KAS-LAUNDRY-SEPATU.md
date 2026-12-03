# Dokumentasi Skema Sistem Kas Laundry Sepatu

> **T-Step Lab · Dokumentasi basis data Supabase/PostgreSQL**  
> Dokumen ini menjelaskan struktur basis data, hubungan antartabel, batasan data, dan alur transaksi pada aplikasi kas laundry sepatu.

## 1. Gambaran umum

Basis data aplikasi menggunakan PostgreSQL melalui Supabase dan memiliki **empat entitas utama**:

| Entitas | Tabel | Peran |
|---|---|---|
| Pelanggan | `customers` | Menyimpan identitas pelanggan yang memiliki pesanan. |
| Layanan | `services` | Menyimpan jenis perawatan, tarif, dan estimasi pengerjaan. |
| Pesanan | `orders` | Menyimpan transaksi laundry, status pengerjaan, dan informasi penyerahan sepatu. |
| Pembayaran | `payments` | Mencatat penerimaan pembayaran pesanan maupun pengeluaran operasional. |

Satu baris `payments` memiliki tipe transaksi `income` atau `expense`. Dengan demikian, pemasukan dan pengeluaran dicatat dalam satu tabel, bukan pada tabel terpisah. Jurnal umum ditampilkan dari data transaksi secara otomatis dan **tidak disimpan sebagai tabel tersendiri**.

File sumber skema yang dapat dijalankan adalah [`backend/schema.sql`](../backend/schema.sql).

## 2. ERD

```mermaid
erDiagram
    CUSTOMERS ||--o{ ORDERS : "membuat"
    SERVICES ||--o{ ORDERS : "menjadi layanan utama"
    ORDERS ||--o{ PAYMENTS : "memiliki transaksi pemasukan"

    CUSTOMERS {
        uuid id PK
        text name
        text phone
        timestamptz created_at
    }

    SERVICES {
        uuid id PK
        text name UK
        text description
        numeric price
        jsonb price_by_shoe_type
        integer estimated_days
        boolean is_active
        timestamptz created_at
    }

    ORDERS {
        uuid id PK
        text order_number UK
        uuid customer_id FK
        uuid service_id FK
        text shoe_type
        text shoe_brand
        text shoe_size
        text status
        numeric total_amount
        text delivery_type
        text delivery_address
        text delivery_proof
        timestamptz completed_at
        text notes
        timestamptz created_at
    }

    PAYMENTS {
        uuid id PK
        uuid order_id FK "nullable untuk expense"
        numeric amount
        text payment_method
        text transaction_type
        text description
        text category
        timestamptz payment_date
    }
```

### Cara membaca relasi

- **Pelanggan — Pesanan (`customers` 1 : N `orders`)**  
  Satu pelanggan dapat membuat banyak pesanan. Setiap pesanan harus memiliki tepat satu pelanggan karena `orders.customer_id` wajib diisi.
- **Layanan — Pesanan (`services` 1 : N `orders`)**  
  Satu layanan dapat dipakai pada banyak pesanan. Setiap pesanan memiliki satu `service_id` sebagai layanan utama/layanan pada sepatu pertama.
- **Pesanan — Pembayaran (`orders` 1 : N `payments`)**  
  Satu pesanan dapat memiliki nol atau banyak pembayaran, misalnya pembayaran awal dan pelunasan. Pembayaran bertipe `income` wajib terhubung ke tepat satu pesanan.
- **Pengeluaran operasional** tidak memiliki pesanan. Baris `payments` bertipe `expense` menggunakan `order_id = NULL`, serta harus memiliki keterangan dan kategori.

## 3. Rincian entitas dan atribut

### 3.1 `customers` — data pelanggan

| Kolom | Tipe | Aturan | Keterangan |
|---|---|---|---|
| `id` | `uuid` | Primary key, otomatis `gen_random_uuid()` | Identitas unik pelanggan. |
| `name` | `text` | Wajib; 1–120 karakter setelah spasi tepi dibuang | Nama pelanggan. |
| `phone` | `text` | Wajib; 1–30 karakter setelah spasi tepi dibuang | Nomor telepon. Aplikasi menggunakan nomor ini untuk mengenali pelanggan yang kembali. |
| `created_at` | `timestamptz` | Wajib; default `now()` | Waktu data pelanggan dibuat. |

Nomor telepon **tidak didefinisikan sebagai unik** pada skema SQL. Fungsi pembuatan pesanan mencari nomor yang cocok untuk menggunakan kembali data pelanggan, tetapi basis data tidak menetapkan constraint `UNIQUE` pada kolom tersebut.

### 3.2 `services` — katalog layanan dan tarif

| Kolom | Tipe | Aturan | Keterangan |
|---|---|---|---|
| `id` | `uuid` | Primary key, otomatis | Identitas layanan. |
| `name` | `text` | Wajib dan unik | Nama layanan, misalnya Fast Clean atau Deep Clean. |
| `description` | `text` | Opsional | Penjelasan layanan. |
| `price` | `numeric(12,2)` | Wajib; nilai minimal 0 | Tarif dasar layanan. |
| `price_by_shoe_type` | `jsonb` | Wajib; default `{}` | Tarif menurut jenis/bahan sepatu. |
| `estimated_days` | `integer` | Wajib; default 3; lebih dari 0 | Estimasi pengerjaan dalam hari. |
| `is_active` | `boolean` | Wajib; default `true` | Menandai layanan yang masih tersedia. |
| `created_at` | `timestamptz` | Wajib; default `now()` | Waktu layanan dibuat. |

Contoh bentuk `price_by_shoe_type`:

```json
{
  "canvas": 30000,
  "suede": 42000,
  "white": 36000,
  "kids": 26000,
  "leather": 45000,
  "mesh": 33000,
  "other": 30000
}
```

Kunci yang digunakan aplikasi adalah `canvas`, `suede`, `white`, `kids`, `leather`, `mesh`, dan `other`. Skema SQL menginisialisasi empat layanan contoh dan mengisi peta tarif ketika nilainya masih kosong.

### 3.3 `orders` — pesanan laundry

| Kolom | Tipe | Aturan | Keterangan |
|---|---|---|---|
| `id` | `uuid` | Primary key, otomatis | Identitas internal pesanan. |
| `order_number` | `text` | Wajib dan unik | Nomor yang ditampilkan kepada pengguna. Dibentuk dari tanggal dan sequence pesanan. |
| `customer_id` | `uuid` | FK ke `customers.id`, wajib | Pelanggan pemilik pesanan. |
| `service_id` | `uuid` | FK ke `services.id`, wajib | Layanan utama/layanan pada item pertama. |
| `shoe_type` | `text` | Wajib; default `canvas`; 1–20 karakter | Jenis/bahan sepatu pertama. |
| `shoe_brand` | `text` | Wajib; maksimal 80 karakter | Merek sepatu pertama. |
| `shoe_size` | `text` | Wajib; maksimal 20 karakter | Ukuran sepatu pertama. |
| `status` | `text` | Wajib; default `received` | Status pengerjaan dan penyerahan pesanan. |
| `total_amount` | `numeric(12,2)` | Wajib; minimal 0 | Total tagihan pesanan, termasuk ongkir bila berlaku. |
| `delivery_type` | `text` | Wajib; `pickup` atau `delivery` | Menentukan alur akhir: diambil sendiri atau diantar. |
| `delivery_address` | `text` | Wajib secara teknis; default string kosong | Alamat jemput/antar sesuai skenario pesanan. |
| `delivery_proof` | `text` | Opsional | Data foto bukti pengantaran. |
| `completed_at` | `timestamptz` | Opsional | Waktu pesanan ditandai selesai. |
| `notes` | `text` | Opsional | Catatan pelanggan dan metadata internal aplikasi. |
| `created_at` | `timestamptz` | Wajib; default `now()` | Waktu pesanan dibuat. |

Nilai status yang diterima basis data:

| Nilai | Makna |
|---|---|
| `received` | Pesanan diterima. |
| `washing` | Sepatu sedang dicuci/dikerjakan. |
| `drying` | Status pengeringan yang masih didukung untuk data/alur lama. |
| `ready` | Pengerjaan selesai dan sepatu siap diambil atau diantar. |
| `in_transit` | Sepatu sedang dalam perjalanan ke pelanggan. |
| `delivered` | Pesanan selesai diserahkan. |

#### Detail beberapa pasang sepatu

Walaupun satu pesanan dapat berisi beberapa pasang dengan layanan berbeda, skema saat ini **belum mempunyai tabel `order_items`**. Rincian semua pasang disimpan aplikasi sebagai JSON yang dienkode Base64URL pada awalan khusus di `orders.notes`. Item pertama juga mengisi kolom `service_id`, `shoe_type`, `shoe_brand`, dan `shoe_size` yang tersedia secara langsung pada baris pesanan.

Metadata logistik—seperti cara sepatu diterima, cara dikembalikan, biaya antar, dan penanda permintaan antar setelah pesanan siap—juga disimpan di payload tersebut. Backend membaca payload dan menghilangkan penanda internal saat menyajikan catatan pesanan kepada antarmuka.

**Implikasi:** hubungan satu pesanan ke beberapa pasang tidak direpresentasikan sebagai relasi tabel pada ERD fisik. Isi pasang kedua dan seterusnya tidak memiliki foreign key langsung ke `services`; tarif dan nama layanannya ikut disimpan di payload. Dengan demikian, ERD di atas menggambarkan tabel dan relasi PostgreSQL yang nyata, bukan struktur JSON internal aplikasi.

### 3.4 `payments` — pemasukan dan pengeluaran

| Kolom | Tipe | Aturan | Keterangan |
|---|---|---|---|
| `id` | `uuid` | Primary key, otomatis | Identitas transaksi. |
| `order_id` | `uuid` | FK ke `orders.id`, boleh `NULL` untuk pengeluaran | Pesanan yang menerima pembayaran. Foreign key menggunakan `ON DELETE CASCADE`. |
| `amount` | `numeric(12,2)` | Wajib; lebih dari 0 | Nilai transaksi. |
| `payment_method` | `text` | Wajib; `cash`, `transfer`, atau `qris` | Metode pembayaran/pengeluaran. |
| `payment_date` | `timestamptz` | Wajib; default `now()` | Waktu transaksi dicatat. |
| `transaction_type` | `text` | Wajib; `income` atau `expense`; default `income` | Jenis arus kas. |
| `description` | `text` | Opsional secara umum; wajib untuk `expense` | Keterangan pengeluaran. |
| `category` | `text` | `supplies`, `operations`, atau `other` | Kategori pengeluaran. Wajib untuk `expense`. |

Constraint `payments_transaction_reference_check` menjaga kombinasi referensi berikut:

- `income`: `order_id` wajib terisi.
- `expense`: `order_id` harus `NULL`, `description` tidak boleh kosong, dan `category` wajib terisi.

## 4. Aturan bisnis utama

### Pembuatan pesanan dan pembayaran awal

Backend memeriksa layanan aktif dan menghitung tarif masing-masing pasang. Total tagihan adalah jumlah tarif layanan ditambah biaya antar yang berlaku.

- **Pelanggan antar ke toko dan ambil sendiri:** pembayaran awal minimal 70% dari tarif setiap pasang.
- **Pelanggan antar ke toko dan meminta karyawan mengantar:** biaya tetap Rp5.000 per pesanan ditambahkan ke total. Biaya ini hanya dikenakan sekali, bukan per pasang.
- **Karyawan menjemput dari rumah dan mengantar kembali:** pembayaran awal wajib lunas 100%.

Nilai minimum pembayaran diperiksa kembali oleh backend sebelum pesanan disimpan. Pembayaran berikutnya dicatat sebagai transaksi `income` yang terhubung dengan pesanan.

### Permintaan antar setelah sepatu siap

Untuk pesanan yang awalnya direncanakan diambil sendiri, Admin dapat mencatat permintaan antar ketika statusnya `ready`. Sistem menambahkan biaya antar Rp5.000 ke `orders.total_amount` dan mencatat alamat tujuan.

Pada alur permintaan antar tambahan:

1. Status pembayaran ditampilkan sebagai **Belum lunas** atau **Lunas**, berdasarkan jumlah seluruh pembayaran dibandingkan total tagihan terbaru.
2. Pembayaran pelunasan tambahan hanya dapat dicatat dengan metode `qris`.
3. Nominal pembayaran yang ditawarkan adalah seluruh sisa tagihan, termasuk biaya antar.
4. Status tidak dapat dipindahkan ke `in_transit` sebelum jumlah pembayaran mencapai total tagihan.
5. Setelah pesanan diantar, foto bukti pengantaran diperlukan untuk menyelesaikan status pesanan.

Skema menyimpan pembayaran QRIS seperti pembayaran lain pada tabel `payments`. Pembatasan QRIS dan pemeriksaan lunas untuk permintaan antar tambahan diterapkan pada backend aplikasi.

### Pengeluaran dan jurnal

Pengeluaran operasional dicatat pada `payments` dengan `transaction_type = 'expense'`, tanpa `order_id`, beserta keterangan dan kategori. Buku kas dan jurnal umum dibentuk dari transaksi ini dan pembayaran pesanan. Tidak ada entitas `journal_entries` pada skema SQL saat ini.

## 5. Integritas, indeks, dan keamanan

### Integritas data

- ID utama menggunakan UUID yang dibuat dengan `gen_random_uuid()`.
- `order_number` dan nama layanan tidak boleh duplikat.
- Constraint `CHECK` membatasi panjang nama, telepon, merek/ukuran sepatu, harga, status, jenis transaksi, kategori, dan metode pembayaran.
- Penghapusan pesanan akan menghapus baris pembayaran terkait melalui `ON DELETE CASCADE`.
- Fungsi `record_order_payment` mengunci pesanan saat menghitung sisa tagihan dan menolak pembayaran yang melampaui sisa tersebut.

### Indeks

Skema menambahkan indeks untuk mempercepat pencarian:

- Pesanan berdasarkan pelanggan: `orders_customer_id_idx`.
- Pesanan berdasarkan layanan: `orders_service_id_idx`.
- Pesanan terbaru: `orders_created_at_idx`.
- Pembayaran berdasarkan pesanan: `payments_order_id_idx`.
- Pembayaran terbaru: `payments_payment_date_idx`.

### Row Level Security (RLS)

RLS diaktifkan pada keempat tabel. File skema ini tidak membuat kebijakan RLS untuk akses langsung pengguna `anon`/`authenticated`. Aplikasi menggunakan backend sebagai perantara untuk mengakses Supabase; kunci rahasia/service-role harus tetap berada di backend dan tidak boleh dimasukkan ke frontend atau dokumen publik.

## 6. Fungsi PostgreSQL

| Fungsi | Tanggung jawab |
|---|---|
| `create_order_with_payment(...)` | Memvalidasi data pesanan dasar, mencari atau membuat pelanggan berdasarkan telepon, membuat nomor pesanan, menyimpan pesanan pertama, dan mencatat pembayaran awal bila diberikan. |
| `record_order_payment(p_order_id, p_amount, p_payment_method)` | Mengunci pesanan, menghitung pembayaran yang sudah masuk, memvalidasi sisa tagihan, dan menyimpan satu transaksi pemasukan. |

Kedua fungsi menggunakan `SECURITY DEFINER`, membatasi `search_path`, dan hak eksekusinya dicabut dari `public`, `anon`, serta `authenticated`, lalu diberikan kepada `service_role`.

Untuk pesanan multi-pasang, backend memanggil fungsi pembuatan pesanan untuk membuat baris dasar, lalu memperbarui jumlah total dan payload detail sepatu sebelum mencatat pembayaran. Alur ini penting dipahami ketika menelusuri data pesanan melalui SQL secara langsung.

## 7. Sequence nomor pesanan

Sequence `public.order_number_seq` menyediakan angka urut untuk nomor pesanan. Fungsi pembuatan pesanan membentuk nomor dengan pola:

```text
ORD-YYYYMMDD-NNNNN
```

Contoh bentuk nomor: `ORD-20261102-00001`. Nomor pesanan unik dan berbeda dari UUID internal pada kolom `orders.id`.

## 8. Menjalankan skema

1. Buka **Supabase Dashboard → SQL Editor**.
2. Buka file [`backend/schema.sql`](../backend/schema.sql) pada proyek.
3. Jalankan isi file sebagai satu skrip pada project Supabase yang digunakan aplikasi.
4. Periksa hasil eksekusi dan pastikan tabel `customers`, `services`, `orders`, `payments` serta fungsi RPC berhasil dibuat.
5. Jalankan aplikasi melalui backend dan pastikan status koneksi Supabase menunjukkan berhasil.

Skrip menggunakan `CREATE ... IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, dan `CREATE OR REPLACE FUNCTION` untuk mendukung pembaruan skema yang telah dipakai aplikasi. Tetap tinjau perubahan SQL sebelum menjalankannya pada basis data produksi.

## 9. Batasan model saat ini dan pengembangan berikutnya

Struktur empat entitas memenuhi kebutuhan aplikasi sekarang, tetapi mempunyai konsekuensi normalisasi berikut:

1. **Belum ada tabel item pesanan.** Rincian beberapa pasang dan layanan tiap pasang diserialisasi pada `orders.notes`. Query SQL, laporan relasional, dan analisis per jenis sepatu menjadi lebih rumit.
2. **Layanan pada kolom `orders.service_id` hanya satu.** Untuk pesanan multi-pasang, foreign key itu mewakili item pertama; hubungan layanan untuk item lain berada di payload.
3. **Sebagian metadata logistik disimpan di payload.** Cara jemput/kembali, ongkir, dan permintaan antar setelah pesanan siap tidak mempunyai kolom khusus.
4. **Jurnal tidak persisten.** Jurnal dihitung dari transaksi pembayaran, penyelesaian pesanan, dan pengeluaran ketika halaman aplikasi dimuat.

Jika kebutuhan pelaporan dan audit berkembang, model yang lebih ternormalisasi dapat menambahkan tabel `order_items` untuk setiap pasang, tabel atau kolom terstruktur untuk logistik, dan tabel jurnal jika hasil jurnal perlu disimpan sebagai snapshot akuntansi.

---

**Sumber kebenaran skema:** [`backend/schema.sql`](../backend/schema.sql)  
**Backend dan aturan aplikasi:** [`backend/app.js`](../backend/app.js)
