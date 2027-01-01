# Dokumentasi Teknis Web AI Scanner

Catatan pekerjaan sampai 26 Desember 2026. Cara memakai aplikasinya ada di [Panduan Pengguna](PANDUAN-PENGGUNA.md).

## Ringkasan

Aplikasi dipindahkan dari Supabase ke PostgreSQL di server sendiri, dengan FastAPI sebagai penghubung. Login, foto, dan hasil scan sekarang tersimpan di database, dan data contoh sudah dihapus dari frontend.

| | Sebelum | Sekarang |
|---|---|---|
| Penyimpanan data | Supabase | PostgreSQL di server sendiri |
| Akun | Akun demo tertulis di kode frontend | Akun di database, password disimpan sebagai hash Argon2 |
| Foto | Tabel Supabase, bersama data scan | Disimpan di server, hanya bisa dibuka setelah login |
| Isi layar | Banyak data contoh | Scan asli dari database |
| Kode backend | Hanya di server | Ada di folder `backend/` |

## Arsitektur

```mermaid
flowchart LR
    U[Browser] --> N[Next.js<br/>port 3000]
    N --> F[FastAPI<br/>port 8001]
    F --> P[(PostgreSQL)]
    F --> S[Penyimpanan foto<br/>dan lampiran pesan]
    F --> O[OCR dan tiang pintu<br/>port 4444]
    N --> D[Damage-API, karat dan penyok<br/>port 4446]
    F --> V[Server video CCTV]
    C[Kamera CCTV] --> V
    V --> G[Pemindai otomatis]
    G --> O
    G --> D
    G --> P
```

Browser hanya berbicara dengan Next.js. Alamat dan password database hanya diketahui backend.

### Model AI

Model berjalan di container terpisah. Kode Damage-API ada di folder `Damage-API/`. Kode OCR dan semua file model (`.pt`) **belum ada di repository ini**.

| Model | Container | Tugas |
|---|---|---|
| `rapidOCR.pt` dan library RapidOCR | `kontainer-ocr-api`, alamat `/scan` | Model mencari letak nomor, tipe, dan plat, lalu RapidOCR membaca tulisannya |
| `best_batang.pt` | `kontainer-ocr-api`, ikut dalam `/scan`, atau `/locking-bar` untuk tiang saja | Mencari tiang pintu dan mengukur lengkungannya |
| Model karat dan penyok | `damage-api`, alamat `/detect` | Mengukur persentase karat per panel di sisi kiri, kanan, dan atap, serta mencari penyok di semua sisi |

Tiang pintu dinilai **BENGKOK** kalau lengkungannya lebih dari 1% panjang tiang, dan **CEK MANUAL** kalau 0,6% sampai 1%. Dataset-nya baru punya 5 foto tiang bengkok, dan belum satu pun dinilai BENGKOK. Karena itu petugas memeriksa dan bisa membetulkannya sebelum disimpan.

Next.js memanggil Damage-API langsung, karena Damage-API butuh sisi, daftar model, dan sudut kontainer. Hak akses tetap ditanyakan ke backend lebih dulu. Container `web-ai-scanner` dan `damage-api` harus berada di jaringan Docker yang sama (`scanner-network`). Alamatnya bisa diganti lewat `DAMAGE_API_URL`, dan alamat backend lewat `BACKEND_URL`.

### Karat, penyok, dan Final check

Alur lengkapnya, pemakaian file `.pt`, dan cara menyesuaikannya ke project lain ada di [Panduan Deteksi Kerusakan](PANDUAN-DETEKSI-KERUSAKAN.md).

- Setiap sisi dibagi 2 × 2 panel: L1 sampai L4, R1 sampai R4, T1 sampai T4. Panel yang karatnya melebihi batas di halaman Repair rates menjadi satu temuan seluas panel. Karat di sisi belakang belum diperiksa.
- Kalau sudut kontainer ditandai di kedua foto, kerusakan lama dan baru dicocokkan di permukaan kontainer. Kalau tidak, dipakai jarak letaknya di foto.
- Panel karat dibandingkan dari persentasenya: baru kalau sebelumnya di bawah batas dan naik paling sedikit 2 poin.
- Temuan yang ditolak di Final check baru dihapus dari database saat petugas meninggalkan halaman itu atau menyetujui scan, supaya Undo tetap bisa.
- **Hanya tersimpan di browser petugas**: garis tepi dan persentase karat, perkiraan kedalaman penyok, dan kemajuan Final check. Karena itu supervisor di komputer lain memeriksa ulang setiap sisi sebelum menyetujui. Database belum punya tempat untuk itu. Di komputer lain temuan, harga, dan keputusannya tetap sama, tetapi garis karatnya tidak tampil.
- Pengolahan gambar menurut cuaca hanya dipakai untuk membaca nomor. Damage-API menerima foto asli, karena karat dinilai dari warnanya.
- Kalibrasi kamera dipakai untuk ukuran penyok, lubang, dan goresan kalau sudut kontainer tidak ditandai. Luas panel karat selalu dari ukuran kontainer menurut kode ISO.
- **Pemindai otomatis belum memakai Damage-API.** Scan dari CCTV masih memakai model lama (`damage-ocr`), jadi karatnya berupa kotak biasa, bukan panel.

## Yang terjadi saat scan

Cara utamanya lewat pemindai CCTV, dijelaskan di bagian **Pemindai otomatis**. Diagram ini untuk foto yang diunggah petugas:

```mermaid
sequenceDiagram
    actor P as Petugas
    participant W as Next.js
    participant B as FastAPI
    participant AI as OCR dan deteksi
    participant DB as PostgreSQL
    loop Setiap sisi kontainer
        P->>W: Pilih foto, Analyse photo
        W->>B: Kirim foto
        B->>AI: Baca nomor (REAR) dan cari kerusakan
        AI-->>P: Hasil untuk diperiksa
        P->>W: Koreksi, Save side
    end
    P->>W: Finish inspection
    W->>B: Unggah foto
    B->>DB: Catat foto
    W->>B: Kirim data scan
    B->>DB: Simpan inspeksi, foto, dan kerusakan
    DB-->>P: Scan tampil di layar
```

Data inspeksi disimpan dalam satu transaksi. Kalau satu bagian gagal, semuanya dibatalkan, jadi tidak ada scan yang tersimpan setengah.

## Yang terjadi saat mengirim pesan

```mermaid
sequenceDiagram
    actor A as Pengirim
    participant W as Next.js
    participant B as FastAPI
    participant S as Penyimpanan
    participant DB as PostgreSQL
    actor C as Penerima
    A->>W: Teks, gambar, atau dokumen
    W->>W: Tolak kiriman dari situs lain atau terlalu besar
    W->>B: Teruskan bersama cookie login
    B->>DB: Boleh mengirim ke orang ini?
    alt Ada lampiran
        B->>B: Periksa isi file, simpan ulang gambar
        B->>S: Simpan dengan nama acak
    end
    B->>DB: Simpan pesan dan data lampiran sekaligus
    C->>B: Ada yang baru? (setiap 3 detik)
    C->>B: Buka percakapan
    B->>DB: Tandai sudah dibaca
    DB-->>A: Centang satu menjadi centang dua biru
```

Kalau pesannya gagal dicatat, filenya ikut dihapus.

## Keamanan

| Risiko | Yang dilakukan |
|---|---|
| Orang luar memakai aplikasi | Semua data, foto, CCTV, dan AI wajib login. AI hanya untuk akun yang boleh melakukan scan |
| Menebak password | Setelah 8 kali salah, akun itu harus menunggu sampai 5 menit. Hitungannya di memori, jadi kembali nol saat backend dinyalakan ulang |
| Situs lain mengirim perubahan atas nama pengguna | Next.js menolak permintaan yang `Origin`-nya berbeda dari alamat aplikasi |
| File berbahaya | Jenis file diperiksa dari isinya, bukan namanya. HTML, SVG, program, dan dokumen ber-macro ditolak |
| File memenuhi memori atau disk | Maksimal 15 MB per file, diperiksa di Next.js dan di backend. Maksimal 30 pesan per menit per orang |
| Lokasi pengambilan foto bocor lewat chat | Gambar chat disimpan ulang, jadi GPS dan data kameranya terbuang |
| Lampiran dibuka orang lain | Hanya pengirim dan penerima yang bisa membukanya |
| Dokumen berjalan sebagai halaman web | Dokumen selalu diunduh, tidak pernah dibuka di alamat aplikasi |
| Skrip dari luar, atau halaman ditempel di situs lain | Header `Content-Security-Policy` dan `X-Frame-Options` di `next.config.ts` |
| Daftar alamat API terbaca | `/docs` dan `/openapi.json` dimatikan. Next.js hanya meneruskan alamat yang terdaftar |
| Bukti diubah | Akun database aplikasi tidak punya hak mengubah atau menghapus lampiran dan isi pesan |

**Batasnya.** File diperiksa jenisnya, tetapi **tidak dipindai antivirus**. Siapa pun yang tahu sebuah username bisa sengaja salah login supaya akun itu harus menunggu.

**Yang masih harus dilakukan di server:**

1. Pasang HTTPS, lalu isi `COOKIE_SECURE=true`. Selama masih `http`, password dan cookie bisa disadap di jaringan. Reverse proxy-nya harus meneruskan header `Host` yang asli, kalau tidak semua penyimpanan ditolak.
2. Tutup port 4444, 4445, dan 4446 dari luar. Model AI di sana masih bisa dipakai tanpa login.

## Cara menghitung biaya

```mermaid
flowchart TD
    A[Kerusakan] --> B{Goresan dengan panjang,<br/>atau penyok yang sudah diukur dalamnya?}
    B -- Ya --> C[Harga dari daftar menurut ukuran]
    B -- Tidak --> D[Luas, dari kotak di foto<br/>atau hasil ukur petugas]
    D --> E[Keparahan menurut luas]
    E --> F[Luas × tarif per cm² × faktor keparahan]
    F --> G[Naikkan ke harga minimum kalau ada]
    C --> H[Bulatkan ke rupiah]
    G --> H
```

| Tingkat | Penyok | Karat | Faktor |
|---|---|---|---|
| Light | Tidak dipakai | Di bawah 800 cm² | 0,75 |
| Minor | Di bawah 600 cm² | Tidak dipakai | 1,00 |
| Moderate | 600 sampai 2.500 cm² | 800 sampai 3.000 cm² | 1,45 |
| Major | Di atas 2.500 cm² | Di atas 3.000 cm² | 2,10 |

Penyok naik satu tingkat kalau perkiraan kedalamannya 35 mm atau lebih. Temuan satu panel karat selalu moderate, atau major mulai 20% karat.

Panjang goresan dari AI diukur sepanjang goresannya (`lineLengthCm` di `src/lib/rust.ts`), bukan dari kotaknya.

Contoh: penyok minor 406,4 cm² menjadi 406,4 × Rp135 × 1,00 = **Rp54.864**.

Untuk sisi kiri, kanan, dan atap, ukuran nyata dihitung dari ukuran kontainer menurut kode ISO, dan diluruskan memakai sudut yang ditandai (`boxSizeCm` di `src/lib/rust.ts`). Sisi belakang, atau kode ISO yang tidak dikenal, memakai perkiraan ini:

| Foto | Lebar yang dipakai |
|---|---|
| Dari kamera yang sudah dikalibrasi | Lebar hasil kalibrasi |
| Lebih panjang dari 2:1, yaitu foto satu sisi penuh | Panjang kontainer dari huruf pertama kode ISO: `2` = 6,06 m (20 kaki), `4` = 12,19 m (40 kaki), `L` = 13,72 m (45 kaki). Tanpa kode ISO dipakai 12,19 m |
| Selain itu | 3 m |

Tanpa kalibrasi, ini hanya benar kalau foto sisi penuh dipotong pas selebar kontainer. Jarak kamera yang berbeda membuatnya keliru, dan salah jarak sedikit saja berpengaruh besar karena luas dihitung kuadrat. Karena itu petugas bisa mengisi luas hasil ukur.

Kerusakan light dan minor yang belum diputuskan dianggap keausan wajar. **Lubang dan retak tidak pernah dianggap wajar secara otomatis**, karena air bisa masuk. Aturannya ada di `src/lib/damage-review.ts`.

Batas karat per panel (`rustLimitPct`) ikut disimpan di `rules` pada tarif yang sama. Tarif yang belum memuatnya memakai 10%.

Tarif disimpan di tabel `rate_versions`. Setiap perubahan menjadi versi baru, dan setiap scan mencatat versi yang dipakainya. Jadi perubahan harga tidak mengubah scan lama. Perhitungannya ada di `priceDefect` dalam `src/lib/iso6346.ts`.

## Yang sudah dikerjakan

1. **Koneksi database.** Backend tersambung ke PostgreSQL memakai akun database dengan izin terbatas.
2. **Login dan sesi.** Login, logout, dan pilihan tetap masuk. Token sesi disimpan di cookie yang tidak bisa dibaca JavaScript.
3. **Foto.** Unggah dan buka foto, dengan pemeriksaan format, ukuran, dan hak akses lokasi.
4. **Scan dan riwayat.** Menyimpan scan empat sisi beserta kerusakannya, dan menampilkan 200 scan terbaru.
5. **Review.** Koreksi, keputusan tagihan, Flag, dan Approve tersimpan dan tercatat di `audit_events`. Haknya dibatasi per peran.
6. **Tarif.** Tersimpan per versi di database.
7. **Pesan, alert, dan CCTV.** Termasuk lampiran, balasan, hapus pesan, video live, dan putar ulang.
8. **Pemindai otomatis.** Kontainer yang lewat di CCTV dipindai dan disimpan sendiri. Sudah terpasang, menunggu kamera.
9. **Approvals.** Daftar scan yang menunggu disetujui atau perlu dibetulkan.
10. **Frontend.** Supabase dilepas. Alert contoh, kamera contoh, antrean sync, integrasi, dan foto sampel dihapus.
11. **Tampilan baru.** Semua halaman memakai satu gaya dan komponen bersama, halaman **Gate inspection** dibagi tiga, dan ada halaman **Sync & rates**. Backend, alamat API, dan tabel tidak berubah, jadi pemasangannya cukup mengganti frontend.
12. **Dashboard per peran.** Halaman pertama berbeda untuk operator, supervisor, dan admin. Halaman **Gate inspection** pindah dari `/` ke `/inspection`.
13. **Kelola akun.** Admin menambah operator dan supervisor, mengganti password, dan menonaktifkan akun dari halaman **Accounts**.
14. **Atur kamera.** Admin menyambungkan CCTV, memilih kondisi cuaca, dan mengalibrasi ukuran dari halaman **Camera setup**. Sudah terpasang, menunggu kamera.
15. **Pemasangan.** Frontend, backend, server video, dan pemindai berjalan sebagai container Docker.

### Perubahan tabel `defects`

Dua perubahan ini dibuat langsung di database. **Skrip SQL-nya belum ada di repository**, jadi perlu diterapkan lagi kalau database dibuat dari awal.

- Ditambah sumber `AI` dan kolom `confidence`, supaya hasil deteksi AI bisa disimpan.
- Aturan kedalaman diperbaiki. Sebelumnya kerusakan selain penyok, misalnya karat, selalu ditolak walaupun kedalamannya kosong.

### Kebutuhan di atas skema dasar v10

Dokumen desain database memuat 22 tabel (migrasi v1 sampai v10) dan ditulis untuk alur manual tanpa AI. Aplikasi ini juga butuh:

| Yang dibutuhkan | Asal | Kalau belum ada |
|---|---|---|
| `defects.source = 'AI'`, kolom `confidence`, aturan kedalaman yang diperbaiki | Diubah langsung di database, skripnya belum ada di repository | Scan dengan temuan AI gagal disimpan |
| `captures.locking_bars` | `003_locking_bars.sql` | Semua scan gagal disimpan dan riwayat gagal dimuat |
| `messages`, `alert_reads`, `message_attachments`, `messages.reply_to_id` | `002`, `004`, `005`, `006` | Pesan dan alert gagal |
| Site, tarif aktif, akun, dan gate bernama `Yard inspection bay`, `Batch audit queue`, `Gate CCTV lane`, `Gantry portal lane` | Diisi admin | Login atau penyimpanan scan ditolak |

Karat satu panel penuh disimpan sebagai temuan `RUST` dengan `confidence` tepat 1, karena dihitung dari persentase. Kedalaman penyok dari bayangan foto tidak masuk `manual_depth_mm`; kolom itu hanya untuk hasil ukur petugas.

### Tabel `messages`

SQL-nya ada di `backend/migrations/002_messages.sql`. Jalankan **sebelum** memasang backend yang memakai pesan. Skrip ini hanya menambah tabel baru.

### Kolom `captures.locking_bars`

SQL-nya ada di `backend/migrations/003_locking_bars.sql`. Jalankan **sebelum** memasang backend yang memakainya. Skrip ini hanya menambah satu kolom kosong.

Isinya daftar tiang dari kiri ke kanan: `photo_no` (nomor di foto), `status` (setelah diperiksa petugas), `ai_status` (jawaban asli model), dan `curve_percent`. `NULL` berarti tidak diperiksa. Aplikasi tidak punya hak mengubahnya setelah tersimpan.

Model menomori tiang menurut tingkat keyakinan, bukan posisi. Karena itu tiang diurutkan dulu menurut letaknya sebelum dibandingkan.

### Tabel `alert_reads`

SQL-nya ada di `backend/migrations/004_alert_reads.sql`. Jalankan **sebelum** memasang backend yang memakainya. Isi alert dihitung dari data scan; tabel ini hanya mencatat alert mana yang sudah dibaca setiap akun.

### Tabel `message_attachments`

SQL-nya ada di `backend/migrations/005_message_attachments.sql`. Jalankan **setelah** `002` dan **sebelum** memasang backend yang memakainya. Skrip ini hanya menambah satu tabel; `messages` tidak diubah.

Isi pesan tidak boleh kosong. Karena itu lampiran tanpa keterangan memakai nama filenya sebagai isi pesan, dan `has_caption` bernilai `false`.

### Kolom `messages.reply_to_id`

SQL-nya ada di `backend/migrations/006_message_replies.sql`. Jalankan **sebelum** memasang backend yang memakainya. Skrip ini hanya menambah satu kolom kosong. `NULL` berarti pesan biasa.

Backend hanya menerima balasan untuk pesan di percakapan yang sama, supaya isi percakapan orang lain tidak bisa dikutip.

### Kolom `messages.deleted_at`

SQL-nya ada di `backend/migrations/007_message_delete.sql`. Jalankan **setelah** `006` dan **sebelum** memasang backend yang memakainya. Skrip ini hanya menambah satu kolom kosong.

Menghapus pesan hanya mengisi waktu di kolom ini. Isi dan lampirannya **tetap ada di database dan disk** sebagai bukti, tetapi backend tidak mengirimnya lagi ke siapa pun.

### Akun `cctv`

SQL-nya ada di `backend/migrations/008_cctv_account.sql`. Jalankan **sebelum** menyalakan pemindai otomatis. Skrip ini hanya menambah satu akun tanpa password, dan aman dijalankan ulang.

### Menambah akun

Admin menambah operator dan supervisor di halaman **Accounts**. SQL-nya ada di `backend/migrations/009_accounts.sql`. Jalankan **sebelum** memasang backend yang memakainya. Skrip ini hanya menambah fungsi, tidak mengubah tabel atau data, dan aman dijalankan ulang.

Akun database aplikasi tetap tidak punya hak menulis ke tabel akun. Yang boleh hanya menjalankan tiga fungsi:

| Fungsi | Kegunaan |
|---|---|
| `create_account` | Menambah akun `OPERATOR` atau `SUPERVISOR` di lokasi admin |
| `set_account_active` | Menonaktifkan atau mengaktifkan akun |
| `reset_account_password` | Mengganti password |

- Setiap fungsi memeriksa lagi bahwa pelakunya admin yang aktif, dan mencatatnya di `audit_events`.
- Tidak satu pun bisa membuat atau mengubah akun `ADMIN`, akun sendiri, akun `cctv`, atau akun di lokasi lain.
- Menonaktifkan akun atau mengganti password langsung mengakhiri semua sesi login akun itu.
- Akun tidak bisa dihapus, karena namanya menjadi bukti di scan, pesan, dan catatan perubahan.

Skrip `python -m app.create_user` masih ada sebagai cadangan. Skripnya perlu password pemilik database, sama seperti `create_admin`.

### Peran

| Peran | Hak di backend |
|---|---|
| `OPERATOR` | Membuat scan. Mengoreksi scan miliknya sendiri dan scan otomatis dari CCTV, dan memutuskan kerusakan **tidak ditagih**. Berkirim pesan dengan supervisor |
| `SUPERVISOR` | Seperti operator, untuk semua scan di lokasinya. Approve, Flag, dan memutuskan kerusakan yang ditagih |
| `ADMIN` | Mengubah tarif, dan mengelola akun operator dan supervisor. Tidak bisa membuat atau mengubah scan kecuali juga punya peran `SUPERVISOR` |

Satu akun bisa punya lebih dari satu peran. Hak mengubah scan diperiksa fungsi `lock_inspection_grant` di database. Approve, Flag, dan tagihan diperiksa `is_supervisor` di `reviews.py`, dan tarif di `rates.py`. Tombol yang disembunyikan di halaman hanya untuk memudahkan, bukan pengamannya.

`create_admin` membuat akun dengan peran `ADMIN` saja, sedangkan `create_user` membuat `OPERATOR` atau `SUPERVISOR`.

### Alur persetujuan

```mermaid
stateDiagram-v2
    state "Perlu diperiksa" as A
    state "FLAGGED" as B
    state "APPROVED" as C
    [*] --> A: Scan disimpan
    A --> B: Flag, supervisor
    A --> C: Approve, supervisor
    B --> B: Dikoreksi petugas atau supervisor
    B --> C: Approve, supervisor
    C --> [*]: Terkunci
```

- Operator tidak bisa mengganti keputusan **ditagih** dari supervisor. Tetapi kalau operator mengubah data kerusakannya, keputusan itu batal dan supervisor harus memutuskan lagi.
- Mengirim `review: null` membatalkan keputusan sebuah kerusakan.
- Scan percobaan bisa dibatalkan lewat SQL dengan mengubah `status` menjadi `CANCELLED`, dan dicatat di `audit_events`. Scan itu hilang dari semua halaman, tetapi datanya tetap ada. Pembatalan tidak bisa dikembalikan, dan scan yang sudah `APPROVED` tidak bisa dibatalkan.
- Permintaan yang tidak sesuai hak dijawab `403`, dan tidak ada yang tersimpan.

## Alamat API backend

| Metode | Alamat | Kegunaan |
|---|---|---|
| POST | `/api/auth/login` | Login |
| GET | `/api/auth/me` | Data pengguna yang sedang login |
| POST | `/api/auth/logout` | Logout |
| POST | `/api/files` | Unggah foto |
| GET | `/api/files/{id}` | Buka foto |
| POST | `/api/inspections` | Simpan scan |
| GET | `/api/inspections` | Riwayat scan |
| PATCH | `/api/inspections/{id}` | Koreksi nomor, tipe, dan plat |
| POST | `/api/inspections/{id}/defects` | Tambah kotak kerusakan |
| PATCH, DELETE | `/api/inspections/{id}/defects/{defect_id}` | Ubah atau hapus kerusakan, simpan keputusan |
| POST | `/api/inspections/{id}/status` | Approve atau Flag, hanya supervisor |
| GET, POST | `/api/rates` | Baca semua versi tarif, atau simpan versi baru. Menyimpan hanya untuk admin |
| GET, POST | `/api/accounts` | Baca daftar akun, atau tambah operator dan supervisor. Hanya admin |
| POST | `/api/accounts/{id}/status` | Aktifkan atau nonaktifkan akun. Hanya admin |
| POST | `/api/accounts/{id}/password` | Ganti password akun. Hanya admin |
| GET | `/api/camera-settings` | Setelan delapan kamera, tanpa username dan passwordnya. Hanya admin |
| POST | `/api/camera-settings/{kamera}/address` | Isi, ganti, atau lepas alamat RTSP. Hanya admin |
| POST | `/api/camera-settings/{kamera}/conditions` | Pilih kondisi cuaca. Hanya admin |
| POST, DELETE | `/api/camera-settings/{kamera}/calibration` | Simpan atau hapus kalibrasi. Hanya admin |
| GET | `/api/camera-settings/{kamera}/picture` | Satu gambar terbaru, untuk memeriksa dan mengalibrasi. Hanya admin |
| GET | `/api/updates` | Tanda ada data atau pesan baru, ditanya browser setiap 3 detik |
| GET | `/api/messages` | Daftar orang yang bisa dikirimi pesan, dan pesan terakhirnya |
| GET, POST | `/api/messages/{user_id}` | Baca atau kirim pesan, termasuk balasan (`reply_to_id`) |
| POST | `/api/messages/{user_id}/files` | Kirim gambar atau dokumen, dengan keterangan kalau ada |
| GET | `/api/messages/files/{id}` | Buka lampiran |
| DELETE | `/api/messages/{message_id}` | Hapus pesan sendiri, untuk kedua pihak |
| POST | `/api/messages/{user_id}/read` | Tandai sudah dibaca |
| GET, POST | `/api/alerts` | Baca atau simpan tanda alert sudah dibaca |
| POST | `/api/ai/scan` | Baca nomor, tipe, dan plat |
| POST | `/api/ai/detect` | Deteksi kerusakan lama. Web sekarang memakai Damage-API |
| POST | `/api/ai/locking-bar` | Cek tiang pintu |
| GET | `/health`, `/health/db` | Cek backend dan koneksi database |

## Tabel utama

| Tabel | Isi |
|---|---|
| `users`, `local_credentials` | Akun dan hash password |
| `access_grants` | Peran pengguna di setiap lokasi |
| `sessions` | Sesi login |
| `sites`, `gates` | Lokasi dan gate |
| `inspection_lineages`, `inspections` | Data scan |
| `captures`, `file_assets` | Foto setiap sisi |
| `camera_settings` | Alamat, kondisi cuaca, dan kalibrasi setiap kamera |
| `defects` | Kerusakan. Yang dihapus hanya disembunyikan |
| `defect_reviews` | Keputusan wajar atau ditagih |
| `messages` | Pesan petugas dan supervisor |
| `message_attachments` | Gambar dan dokumen di pesan |
| `alert_reads` | Alert yang sudah dibaca setiap akun |
| `audit_events` | Catatan siapa mengubah apa dan kapan |
| `rate_versions` | Versi tarif. Yang sudah berlaku tidak bisa diubah |

Semua tabel ada di skema `scanner`.

## Susunan kode

| Lokasi | Isi |
|---|---|
| `src/app/` | Halaman aplikasi |
| `src/app/api/` | Penghubung browser ke backend |
| `src/app/globals.css` | Warna, font, dan gaya dasar, untuk mode gelap dan terang. Ubah warna di sini, jangan di halaman |
| `src/components/ui.tsx` | Komponen bersama: tombol, kartu, tab, tabel, label status, pemberitahuan, dan tampilan kosong |
| `src/components/AppShell.tsx` | Header, menu, dan lonceng |
| `src/components/dashboard/` | Dashboard operator, supervisor, dan admin. `src/app/page.tsx` memilihnya menurut peran di sesi login |
| `src/components/inspection/` | Bagian-bagian halaman **Gate inspection** |
| `src/components/Dialog.tsx` | Pertanyaan sebelum tindakan yang tidak bisa dibatalkan: `if (await ask({...}))` |
| `src/components/DamageOutline.tsx` | Garis tepi kerusakan dari model segmentasi. Hanya tampil kalau `polygon` di `DefectItem` terisi. Backend belum mengirim dan menyimpannya |
| `src/context/ScannerContext.tsx` | Data scan yang dipakai semua halaman |
| `src/lib/inspections.ts` | Mengambil dan menyimpan scan |
| `src/lib/pairing.ts` | Memasangkan scan before dan after, menandai kerusakan baru, keparahan, dan risiko. `approvalQueue` menyusun daftar **Approvals** |
| `src/lib/auth.ts` | Login di sisi browser |
| `src/lib/backend.ts` | Meneruskan permintaan ke backend, dan menolak yang mencurigakan |
| `src/lib/messages.ts`, `src/components/ChatBubble.tsx` | Pesan dan lampiran |
| `backend/app/main.py` | Awal program backend, OCR, dan deteksi |
| `backend/app/api/` | Alamat API, satu file per bagian. `reviews.py` menyimpan koreksi, keputusan, dan persetujuan. `rates.py` menyimpan tarif, `accounts.py` mengelola akun, `camera_settings.py` mengatur kamera |
| `backend/app/gate_scanner.py` | Pemindai otomatis CCTV, dijalankan sebagai container terpisah |
| `Damage-API/` | Layanan deteksi karat dan penyok, dijalankan sebagai container terpisah. File `.pt` dibagikan terpisah |
| `backend/migrations/` | Skrip SQL perubahan tabel, dijalankan berurutan |
| `backend/app/core/` | Pengaturan dan koneksi database. `measure.py` menghitung luas dan keparahan, dan harus sama dengan `src/lib/measure.ts`. `uploads.py` memeriksa file, `limits.py` membatasi ukuran dan percobaan login |
| `backend/app/create_admin.py`, `create_user.py` | Membuat akun admin pertama, dan akun petugas atau supervisor |

## Pengaturan backend

| Variabel | Nilai bawaan | Keterangan |
|---|---|---|
| `DB_HOST`, `DB_PORT` | `scanner-db`, `5432` | Alamat database |
| `DB_NAME`, `DB_USER` | `scanner`, `scanner_runtime` | Nama database dan akunnya |
| `DB_PASSWORD_FILE` | `/run/secrets/scanner_runtime_password` | File berisi password database |
| `COOKIE_SECURE` | `true` | Isi `false` hanya kalau aplikasi dibuka lewat `http` |
| `FILE_DIR` | `/data/files` | Tempat menyimpan foto dan lampiran pesan, harus berupa volume |
| `VIDEO_HOST` | `cctv-video` | Nama container server video CCTV |
| `OCR_API_URL`, `DAMAGE_API_URL` | `http://kontainer-ocr-api:4444`, `http://damage-ocr:4445` | Alamat kedua model AI |
| `GATE_LANES` | Jalur keluar dan masuk, masing-masing 4 kamera | Hanya untuk pemindai otomatis. Lihat bagian **Pemindai otomatis** |

**Jangan pernah menyimpan password, token, atau file backup di repository ini.**

## Memperbarui aplikasi di server

Urutannya: ambil kode, build, jalankan SQL baru di `backend/migrations/` kalau ada, ganti backend, ganti frontend, lalu ganti pemindai kalau perlu.

Ganti `vBARU` dan `vLAMA` dengan nomor versinya. Jalankan satu per satu, dan lanjut hanya kalau langkah sebelumnya berhasil.

```bash
git pull --ff-only origin ocr-rear-end
```

```bash
sudo docker build -t web-ai-scanner-backend:vBARU ./backend && sudo docker build -t web-ai-scanner:vBARU .
```

Hanya kalau ada skrip SQL baru. Hasilnya harus berakhir dengan `COMMIT`. Kalau muncul `already exists, skipping` padahal skripnya baru pertama kali dijalankan, berhenti dan periksa tabelnya dengan `\d`, karena susunannya bisa berbeda:

```bash
sudo docker exec -i scanner-db psql -U postgres -d scanner -v ON_ERROR_STOP=1 < backend/migrations/NAMA_SKRIP.sql
```

Ganti `LOKASI_FILE_PASSWORD` dengan lokasi file password database di server:

```bash
sudo docker stop web-ai-scanner-backend && sudo docker rename web-ai-scanner-backend web-ai-scanner-backend-vLAMA && sudo docker run -d --name web-ai-scanner-backend --restart unless-stopped --network scanner-network -p 127.0.0.1:8001:8001 -e COOKIE_SECURE=false -v LOKASI_FILE_PASSWORD:/run/secrets/scanner_runtime_password:ro -v web-ai-scanner-files:/data/files web-ai-scanner-backend:vBARU
```

`curl -s http://127.0.0.1:8001/health/db` harus menjawab `healthy` sebelum lanjut:

```bash
sudo docker stop web-ai-scanner && sudo docker rename web-ai-scanner web-ai-scanner-vLAMA && sudo docker run -d --name web-ai-scanner --restart unless-stopped --network scanner-network -p 3000:3000 web-ai-scanner:vBARU
```

`gate-scanner` memakai image backend juga, tetapi hanya perlu diganti kalau kode yang dipakainya berubah: `gate_scanner.py`, `api/files.py`, `api/inspections.py`, atau `core/`. Selama belum diganti, jangan hapus image versi yang dipakainya.

```bash
sudo docker stop gate-scanner && sudo docker rename gate-scanner gate-scanner-vLAMA && sudo docker run -d --name gate-scanner --restart unless-stopped --network scanner-network -v LOKASI_FILE_PASSWORD:/run/secrets/scanner_runtime_password:ro -v web-ai-scanner-files:/data/files web-ai-scanner-backend:vBARU python -m app.gate_scanner
```

Di `sudo docker logs gate-scanner`, tulisan `tidak mengirim video` wajar selama kameranya belum disambungkan. Status `Exited (137)` pada pemindai lama juga wajar.

Container lama tetap tersimpan sebagai cadangan. Hapus setelah versi baru terbukti jalan.

**Jangan jalankan** `docker compose down -v`, `docker volume prune`, atau `docker system prune --volumes`. Perintah itu bisa menghapus database dan foto.

## Yang belum selesai

| Pekerjaan | Keterangan |
|---|---|
| Backup rutin database dan foto | Belum ada jadwalnya |
| Skrip perubahan tabel | Perubahan `defects` belum ada di repository |
| Tarif resmi | Masih harga contoh. Isi di Repair rates, lalu centang sebagai tarif resmi |
| Tiang pintu bengkok | Perlu lebih banyak foto tiang bengkok, lalu latih ulang modelnya |
| Umur kerusakan | Disarankan di browser dengan membandingkan scan sebelumnya. Baru tercatat di database setelah diputuskan atau disetujui |
| Ganti password sendiri | Belum ada. Password hanya bisa diganti admin, dan akun admin masih diurus di server |
| Batas 200 scan | Halaman hanya memuat 200 scan terbaru. Scan lebih lama yang belum disetujui tidak muncul di **Approvals** |
| HTTPS | Perlu dipasang sebelum dipakai umum |
| Kirim ke sistem lain | Sambungan ke PMS/TOS, WMS, dan pelacakan logistik belum dibuat |
| PDF Penjelasan Fitur | Masih menjelaskan prototipe: akun demo, nama menu lama, dan lebar foto 16 meter |
| Kamera CCTV asli | Baru diuji dengan video contoh. Kamera direncanakan hidup Januari 2027 |
| Pemindai otomatis | Baru diuji dengan video contoh. Batas-batas di awal `gate_scanner.py` perlu dicocokkan lagi dengan kamera asli |
| Pembagian kamera | Disiapkan untuk 4 kamera per jalur. Kalau jumlahnya 4 untuk kedua jalur, `GATE_LANES` harus disusun ulang |
| Deteksi kerusakan yang tidak konsisten | Dalam uji, gambar berbeda dari kontainer yang sama bisa memberi jumlah temuan berbeda. Pemindai hanya memeriksa satu gambar per sisi. Dari dua uji dengan video yang sama, tidak ada temuan yang muncul di keduanya |
| Salah deteksi di luar kontainer | Model kerusakan pernah menandai atap bangunan di belakang truk sebagai penyok. Petugas harus menghapusnya. Perbaikannya: latih ulang dengan foto dari gate, atau buang temuan di luar area kontainer |
| Garis tepi kerusakan (polygon) | Tampilannya sudah siap, tetapi model hanya mengirim kotak. Perlu model segmentasi, lalu kolom untuk menyimpannya |
| Angka keyakinan OCR | Tidak disimpan di database, jadi setelah scan disimpan tertulis **Not stored** |
| Setelan kamera | Penyambungan dan kalibrasi baru diuji dengan kamera tiruan. Kondisi cuaca harus dipilih manual |
| Password kamera | Tersimpan di database tanpa enkripsi. Selama belum ada HTTPS, isi hanya lewat VPN |
| Kamera jalur masuk | Pemindai sudah membacanya, tetapi halaman CCTV baru menampilkan 4 kamera jalur keluar |

### Ada di desain database, belum dibuat

Dari dokumen *Database Design & Data Architecture*:

| Bagian | Keadaan sekarang |
|---|---|
| Laporan EIR yang dibekukan saat Approve | Tabel `eir_reports` sudah ada, tetapi belum dipakai. Laporan dihitung ulang dari data scan, yang sudah terkunci, dan versi tarifnya |
| Revisi scan yang sudah disetujui | Belum ada. Kalau ada yang salah setelah Approve, harus scan ulang |
| Membatalkan scan | Status `CANCELLED` ada di database, tetapi belum ada tombolnya |
| Kunjungan kontainer (`container_visits`) | Belum dipakai. Scan masuk dan keluar dipasangkan lewat nomor kontainer |
| Verifikasi ukuran oleh supervisor | Belum ada. Aplikasi hanya mencatat siapa yang mengukur |

Desain itu menahan tagihan resmi sampai kebijakan penagihan, standar ukur, dan tarif disahkan. Sampai saat itu, semua biaya di aplikasi adalah **perkiraan**. Desainnya juga membandingkan scan masuk dengan scan keluar sesudahnya. Alur yang dipakai sekarang sebaliknya: keluar dulu, lalu dibandingkan saat kembali. Aplikasi menerima kedua urutan. Pemilik proses perlu mengesahkannya, karena itu menentukan siapa yang ditagih.

## CCTV

```mermaid
flowchart LR
    A[Kamera, RTSP] --> B[Server video<br/>MediaMTX]
    B --> C[(Rekaman)]
    B --> D[FastAPI<br/>/api/cameras]
    C --> D
    D --> E[Halaman CCTV]
    E --> F[Take pictures]
    F --> G[OCR dan deteksi kerusakan]
```

Server video memakai [MediaMTX](https://github.com/bluenviron/mediamtx) dengan pengaturan di `cctv/mediamtx.yml`. Port-nya tidak dibuka ke luar: browser menonton lewat backend, jadi tetap wajib login sebagai petugas atau supervisor.

| Alamat backend | Kegunaan |
|---|---|
| `GET /api/cameras` | Status setiap kamera: `live`, `unstable`, `down`, atau `off`, beserta resolusinya |
| `GET /api/cameras/{kamera}/live/index.m3u8` | Video live |
| `GET /api/cameras/{kamera}/recordings` | Rentang waktu yang ada rekamannya |
| `GET /api/cameras/{kamera}/clip` | Potongan rekaman, paling lama 120 detik |

`{kamera}` adalah `rear`, `left`, `right`, atau `top`.

- **Alamat kamera** diisi admin di halaman **Camera setup**. Lihat [Setelan kamera](#setelan-kamera).
- **Format video** harus H.264. Banyak browser tidak bisa memutar H.265.
- **Status kamera** dihitung dari server video. `unstable` berarti ada jeda di rekaman 10 menit terakhir. `down` berarti mati padahal alamatnya sudah diisi, atau ada rekamannya dalam 24 jam terakhir. Selain itu `off`.
- **Waktu scan CCTV** diambil dari jam gambarnya (`taken_at`), bukan jam disimpan, supaya urutan masuk dan keluar benar meski gambarnya dari rekaman.
- **Rekaman** disimpan 24 jam. Ubah `recordDeleteAfter` sesuai sisa disk server.

### Setelan kamera

Admin mengaturnya di halaman **Camera setup**, untuk empat kamera jalur keluar dan empat kamera jalur masuk (`entry_rear`, `entry_left`, `entry_right`, `entry_top`). SQL-nya ada di `backend/migrations/010_cameras.sql`. Jalankan **sebelum** memasang backend yang memakainya. Skrip ini hanya menambah tabel `camera_settings` dan satu kolom kosong di `captures`; data lama tidak diubah.

- **Tabel `cameras`** berbeda dari `camera_settings`. Tabel itu dari rancangan awal database, kosong, dan tidak dipakai aplikasi. Jangan dihapus.
- **Alamat RTSP** disimpan di tabel `camera_settings`, lalu dipasang ke server video lewat API-nya. Server video lupa alamat itu setiap dinyalakan ulang, jadi backend mencocokkannya lagi setiap 15 detik.
- **Password kamera** ikut tersimpan di database tanpa enkripsi, karena server video harus memakainya. Password itu tidak pernah dikirim balik ke browser dan tidak masuk log atau catatan perubahan. Pakai akun kamera yang hanya bisa menonton.
- **Kondisi cuaca** mengolah gambar sebelum dibaca AI: `RAIN` menghilangkan bintik, `GLARE` meratakan terang, `NIGHT_IR` menghaluskan lalu meratakan. `DAYLIGHT` tidak mengubah apa pun. Foto yang disimpan sebagai bukti tetap gambar aslinya. Pilihannya diganti manual, tidak mengikuti cuaca sendiri.
- **Kalibrasi** memakai satu garis yang panjang aslinya diketahui, misalnya lebar kontainer 244 cm. Dari situ dihitung lebar nyata yang terlihat kamera, lalu dipakai untuk luas dan panjang kerusakan. Lebar yang berlaku ikut disimpan di setiap foto, jadi laporan lama tidak berubah. Kalau alamat atau bentuk gambarnya berubah, kamera perlu dikalibrasi lagi.

Pengaruh pengolahan cuaca pada pembacaan nomor, diuji dengan 10 foto yang sengaja dibuat buruk:

| Kondisi | Tanpa diolah | Diolah |
|---|---|---|
| Malam | 9 dari 10 | 10 dari 10 |
| Hujan | 9 dari 10 | 10 dari 10 |
| Silau | 10 dari 10 | 10 dari 10 |

Bedanya kecil dan gambarnya tiruan. Uji lagi dengan kamera asli.

### Pemindai otomatis

```mermaid
flowchart TD
    A[Kendaraan menutupi sebagian besar gambar] --> B[Kumpulkan gambar paling tajam<br/>dari setiap kamera]
    B --> C[Jalur kosong lagi:<br/>simpan ke folder antrean]
    C --> D{Ada tanda kontainer<br/>di kamera belakang?}
    D -- Tidak --> X[Dilewati]
    D -- Ya --> E[Baca nomor, tipe, plat, tiang<br/>dan cari kerusakan]
    E --> F[Simpan sebagai At Exit atau At Entry]
    F --> G[Dibandingkan dengan scan sebelumnya]
```

- **Arah** ditentukan oleh jalurnya. Bentuk `GATE_LANES`: `At Exit=REAR:rear,LEFT:left;At Entry=REAR:entry_rear`. Nama kameranya harus ada di `cctv/mediamtx.yml`.
- **Nomor** baru dipercaya kalau lolos check digit **dan** terbaca sama di dua gambar. Kalau tidak, scan disimpan tanpa nomor untuk diisi petugas, supaya tidak dicocokkan dengan kontainer lain.
- **Dua truk yang rapat** dipisah lewat nomornya. Nomor yang sama di jalur yang sama dalam 10 menit tidak disimpan dua kali.
- **Kalau AI atau database mati**, gambarnya menunggu di folder `pemindai/antrean` pada volume foto dan diperiksa setelah hidup lagi. Yang gagal 5 kali dipindah ke `pemindai/gagal`.
- **Kecepatan** mengikuti model OCR, sekitar 7 detik per gambar tanpa GPU, jadi kira-kira satu menit per truk. Kalau truk datang lebih cepat, antreannya bertambah.
- **Akun** `cctv` menjadi pemilik scan otomatis. Akun ini tanpa password, jadi tidak bisa dipakai login, dan haknya hanya di gate CCTV.

Sebelum memasang pemindai, jalankan `backend/migrations/008_cctv_account.sql`. Pemindai memakai image backend yang sama:

```bash
sudo docker run -d --name gate-scanner --restart unless-stopped --network scanner-network -v LOKASI_FILE_PASSWORD:/run/secrets/scanner_runtime_password:ro -v web-ai-scanner-files:/data/files web-ai-scanner-backend:vBARU python -m app.gate_scanner
```

Jalankan satu saja. Dua pemindai akan memeriksa kendaraan yang sama dua kali. Catatannya dibaca dengan `sudo docker logs gate-scanner`.
