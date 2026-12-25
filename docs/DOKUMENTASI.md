# Dokumentasi Teknis Web AI Scanner

Catatan pekerjaan sampai 24 Desember 2026. Cara memakai aplikasinya ada di [Panduan Pengguna](PANDUAN-PENGGUNA.md).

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
    F --> S[Penyimpanan foto]
    F --> O[OCR dan tiang pintu<br/>port 4444]
    F --> D[Deteksi kerusakan<br/>port 4445]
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
| Model kerusakan | `damage-ocr`, alamat `/detect` | Mencari kerusakan |

Tiang pintu dinilai **BENGKOK** kalau lengkungannya lebih dari 1% panjang tiang, dan **CEK MANUAL** kalau 0,6% sampai 1%. Dataset-nya baru punya 5 foto tiang bengkok, dan belum satu pun dinilai BENGKOK. Karena itu hasilnya hanya info: tandanya ikut tersimpan di foto REAR, tetapi statusnya tidak punya kolom sendiri di database.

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

### Tabel `messages`

SQL-nya ada di `backend/migrations/002_messages.sql`. Jalankan **sebelum** memasang backend yang memakai pesan. Skrip ini hanya menambah tabel baru.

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
| GET | `/api/updates` | Tanda ada data atau pesan baru, ditanya browser setiap 3 detik |
| GET | `/api/messages` | Daftar orang yang bisa dikirimi pesan |
| GET, POST | `/api/messages/{user_id}` | Baca atau kirim pesan |
| POST | `/api/messages/{user_id}/read` | Tandai sudah dibaca |
| POST | `/api/ai/scan` | Baca nomor, tipe, dan plat |
| POST | `/api/ai/detect` | Deteksi kerusakan |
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
| `audit_events` | Catatan siapa mengubah apa dan kapan |
| `rate_versions` | Tarif |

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
| `backend/app/main.py` | Awal program backend, OCR, dan deteksi |
| `backend/app/api/` | Login, foto, dan scan. `reviews.py` menyimpan koreksi, keputusan, dan persetujuan |
| `backend/app/core/` | Pengaturan dan koneksi database |
| `backend/app/create_admin.py` | Membuat akun admin pertama |

## Pengaturan backend

| Variabel | Nilai bawaan | Keterangan |
|---|---|---|
| `DB_HOST`, `DB_PORT` | `scanner-db`, `5432` | Alamat database |
| `DB_NAME`, `DB_USER` | `scanner`, `scanner_runtime` | Nama database dan akunnya |
| `DB_PASSWORD_FILE` | `/run/secrets/scanner_runtime_password` | File berisi password database |
| `COOKIE_SECURE` | `true` | Isi `false` hanya kalau aplikasi dibuka lewat `http` |
| `FILE_DIR` | `/data/files` | Tempat menyimpan foto, harus berupa volume |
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
| Menyimpan perubahan harga | Harga di Repair rates kembali ke contoh saat refresh |
| Backup rutin database dan foto | Belum ada jadwalnya |
| Skrip perubahan tabel | Baru `messages` yang ada di repository |
| Tarif resmi | Masih harga contoh dari kode frontend |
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
| `GET /api/cameras` | Kamera mana yang sedang hidup |
| `GET /api/cameras/{kamera}/live/index.m3u8` | Video live |
| `GET /api/cameras/{kamera}/recordings` | Rentang waktu yang ada rekamannya |
| `GET /api/cameras/{kamera}/clip` | Potongan rekaman, paling lama 120 detik |

`{kamera}` adalah `rear`, `left`, `right`, atau `top`.

- **Alamat kamera** diisi lewat environment container server video, misalnya `MTX_PATHS_REAR_SOURCE`. Alamat itu berisi password, jadi jangan ditulis di repository.
- **Format video** harus H.264. Banyak browser tidak bisa memutar H.265.
- **Waktu scan CCTV** diambil dari jam gambarnya (`taken_at`), bukan jam disimpan, supaya urutan masuk dan keluar benar meski gambarnya dari rekaman.
- **Rekaman** disimpan 24 jam. Ubah `recordDeleteAfter` sesuai sisa disk server.
