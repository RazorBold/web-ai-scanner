# Dokumentasi Teknis Web AI Scanner

Catatan pekerjaan sampai 25 Desember 2026. Cara memakai aplikasinya ada di [Panduan Pengguna](PANDUAN-PENGGUNA.md).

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
```

Browser hanya berbicara dengan Next.js. Alamat dan password database hanya diketahui backend.

### Model AI

Model berjalan di container terpisah. Kode dan file modelnya **belum ada di repository ini**.

| Model | Container | Tugas |
|---|---|---|
| `rapidOCR.pt` dan library RapidOCR | `kontainer-ocr-api`, alamat `/scan` | Model mencari letak nomor, tipe, dan plat, lalu RapidOCR membaca tulisannya |
| `best_batang.pt` | `kontainer-ocr-api`, ikut dalam `/scan`, atau `/locking-bar` untuk tiang saja | Mencari tiang pintu dan mengukur lengkungannya |
| Model karat dan penyok | `damage-api`, alamat `/detect` | Mengukur persentase karat per panel di sisi kiri, kanan, dan atap, serta mencari penyok di semua sisi |

Tiang pintu dinilai **BENGKOK** kalau lengkungannya lebih dari 1% panjang tiang, dan **CEK MANUAL** kalau 0,6% sampai 1%. Dataset-nya baru punya 5 foto tiang bengkok, dan belum satu pun dinilai BENGKOK. Karena itu petugas memeriksa dan bisa membetulkannya sebelum disimpan.

Next.js memanggil Damage-API langsung, karena Damage-API butuh sisi, daftar model, dan sudut kontainer. Hak akses tetap ditanyakan ke backend lebih dulu. Container `web-ai-scanner` dan `damage-api` harus berada di jaringan Docker yang sama (`scanner-network`). Alamatnya bisa diganti lewat `DAMAGE_API_URL`, dan alamat backend lewat `BACKEND_URL`.

### Karat, penyok, dan Final check

- Setiap sisi dibagi 2 × 2 panel: L1 sampai L4, R1 sampai R4, T1 sampai T4. Panel yang karatnya melebihi batas di halaman Repair rates menjadi satu temuan seluas panel. Karat di sisi belakang belum diperiksa.
- Kalau sudut kontainer ditandai di kedua foto, kerusakan lama dan baru dicocokkan di permukaan kontainer. Kalau tidak, dipakai jarak letaknya di foto.
- Panel karat dibandingkan dari persentasenya: baru kalau sebelumnya di bawah batas dan naik paling sedikit 2 poin.
- Temuan yang ditolak di Final check baru dihapus dari database saat petugas meninggalkan halaman itu atau menyetujui scan, supaya Undo tetap bisa.
- **Hanya tersimpan di browser petugas**: garis tepi dan persentase karat, perkiraan kedalaman penyok, dan kemajuan Final check. Database belum punya tempat untuk itu. Di komputer lain temuan, harga, dan keputusannya tetap sama, tetapi garis karatnya tidak tampil.

## Yang terjadi saat scan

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
    P->>W: Finish inspection & submit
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
3. Putuskan apakah petugas boleh menyetujui scan miliknya sendiri. Sekarang masih boleh.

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

Contoh: penyok minor 406,4 cm² menjadi 406,4 × Rp135 × 1,00 = **Rp54.864**.

Untuk sisi kiri, kanan, dan atap, ukuran nyata dihitung dari ukuran kontainer menurut kode ISO, dan diluruskan memakai sudut yang ditandai (`boxSizeCm` di `src/lib/rust.ts`). Sisi belakang, atau kode ISO yang tidak dikenal, memakai perkiraan ini:

| Foto | Lebar yang dipakai |
|---|---|
| Lebih panjang dari 2:1, yaitu foto satu sisi penuh | Panjang kontainer dari huruf pertama kode ISO: `2` = 6,06 m (20 kaki), `4` = 12,19 m (40 kaki), `L` = 13,72 m (45 kaki). Tanpa kode ISO dipakai 12,19 m |
| Selain itu | 3 m |

Ini hanya benar kalau foto sisi penuh dipotong pas selebar kontainer. Jarak kamera yang berbeda membuatnya keliru, dan salah jarak sedikit saja berpengaruh besar karena luas dihitung kuadrat. Karena itu petugas bisa mengisi luas hasil ukur.

Kerusakan light dan minor yang belum diputuskan dianggap keausan wajar. **Lubang dan retak tidak pernah dianggap wajar secara otomatis**, karena air bisa masuk. Aturannya ada di `src/lib/damage-review.ts`.

Batas karat per panel (`rustLimitPct`) ikut disimpan di `rules` pada tarif yang sama. Tarif yang belum memuatnya memakai 10%.

Tarif disimpan di tabel `rate_versions`. Setiap perubahan menjadi versi baru, dan setiap scan mencatat versi yang dipakainya. Jadi perubahan harga tidak mengubah scan lama. Perhitungannya ada di `priceDefect` dalam `src/lib/iso6346.ts`.

## Yang sudah dikerjakan

1. **Koneksi database.** Backend tersambung ke PostgreSQL memakai akun database dengan izin terbatas.
2. **Login dan sesi.** Login, logout, dan pilihan tetap masuk. Token sesi disimpan di cookie yang tidak bisa dibaca JavaScript.
3. **Foto.** Unggah dan buka foto, dengan pemeriksaan format, ukuran, dan hak akses lokasi.
4. **Scan dan riwayat.** Menyimpan scan empat sisi beserta kerusakannya, dan menampilkan 200 scan terbaru.
5. **Frontend.** Supabase dilepas. Alert contoh, kamera contoh, antrean sync, integrasi, dan foto sampel dihapus.
6. **Pemasangan.** Frontend dan backend berjalan sebagai container Docker.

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

### Menambah akun

`python -m app.create_user` menambah akun petugas atau supervisor. Skripnya perlu password pemilik database, sama seperti `create_admin`.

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
| POST | `/api/inspections/{id}/status` | Approve atau Flag |
| GET, POST | `/api/rates` | Baca semua versi tarif, atau simpan versi baru. Menyimpan hanya untuk supervisor dan admin |
| GET | `/api/updates` | Tanda ada data atau pesan baru, ditanya browser setiap 3 detik |
| GET | `/api/messages` | Daftar orang yang bisa dikirimi pesan, dan pesan terakhirnya |
| GET, POST | `/api/messages/{user_id}` | Baca atau kirim pesan, termasuk balasan (`reply_to_id`) |
| POST | `/api/messages/{user_id}/files` | Kirim gambar atau dokumen, dengan keterangan kalau ada |
| GET | `/api/messages/files/{id}` | Buka lampiran |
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
| `src/context/ScannerContext.tsx` | Data scan yang dipakai semua halaman |
| `src/lib/inspections.ts` | Mengambil dan menyimpan scan |
| `src/lib/pairing.ts` | Memasangkan scan before dan after, menandai kerusakan baru, keparahan, dan risiko |
| `src/lib/auth.ts` | Login di sisi browser |
| `src/lib/backend.ts` | Meneruskan permintaan ke backend, dan menolak yang mencurigakan |
| `src/lib/messages.ts`, `src/components/ChatBubble.tsx` | Pesan dan lampiran |
| `backend/app/main.py` | Awal program backend, OCR, dan deteksi |
| `backend/app/api/` | Login, foto, dan scan. `reviews.py` menyimpan koreksi, keputusan, dan persetujuan |
| `backend/app/core/` | Pengaturan dan koneksi database. `uploads.py` memeriksa file, `limits.py` membatasi ukuran dan percobaan login |
| `backend/app/create_admin.py` | Membuat akun admin pertama |

## Pengaturan backend

| Variabel | Nilai bawaan | Keterangan |
|---|---|---|
| `DB_HOST`, `DB_PORT` | `scanner-db`, `5432` | Alamat database |
| `DB_NAME`, `DB_USER` | `scanner`, `scanner_runtime` | Nama database dan akunnya |
| `DB_PASSWORD_FILE` | `/run/secrets/scanner_runtime_password` | File berisi password database |
| `COOKIE_SECURE` | `true` | Isi `false` hanya kalau aplikasi dibuka lewat `http` |
| `FILE_DIR` | `/data/files` | Tempat menyimpan foto dan lampiran pesan, harus berupa volume |
| `VIDEO_HOST` | `cctv-video` | Nama container server video CCTV |

**Jangan pernah menyimpan password, token, atau file backup di repository ini.**

## Memperbarui frontend di server

Ganti `vBARU` dan `vLAMA` dengan nomor versinya. Jalankan satu per satu, dan lanjut hanya kalau langkah sebelumnya berhasil.

```bash
git pull --ff-only origin ocr-rear-end
```

```bash
sudo docker build -t web-ai-scanner:vBARU .
```

```bash
sudo docker stop web-ai-scanner && sudo docker rename web-ai-scanner web-ai-scanner-vLAMA && sudo docker run -d --name web-ai-scanner --restart unless-stopped --network scanner-network -p 3000:3000 web-ai-scanner:vBARU
```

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
| Pengelolaan akun | Belum ada halamannya, masih lewat skrip `create_user` |
| HTTPS | Perlu dipasang sebelum dipakai umum |
| Kamera CCTV asli | Baru diuji dengan video contoh. Kamera direncanakan hidup Januari 2027 |
| Ambil gambar otomatis | Sekarang petugas menekan **Take pictures**. Belum ada yang mendeteksi kontainer lewat |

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

- **Alamat kamera** diisi lewat environment container server video, misalnya `MTX_PATHS_REAR_SOURCE`. Alamat itu berisi password, jadi jangan ditulis di repository.
- **Format video** harus H.264. Banyak browser tidak bisa memutar H.265.
- **Status kamera** dihitung dari server video. `unstable` berarti ada jeda di rekaman 10 menit terakhir. `down` berarti mati padahal alamatnya sudah diisi, atau ada rekamannya dalam 24 jam terakhir. Selain itu `off`.
- **Waktu scan CCTV** diambil dari jam gambarnya (`taken_at`), bukan jam disimpan, supaya urutan masuk dan keluar benar meski gambarnya dari rekaman.
- **Rekaman** disimpan 24 jam. Ubah `recordDeleteAfter` sesuai sisa disk server.
