# Dokumentasi AI Server

`ai-server` adalah program AI yang membaca nomor kontainer, tipe, dan plat, sekaligus memeriksa tiang pintu dari foto belakang kontainer. Keadaannya per 27 Desember 2026.

Aplikasi web, database, CCTV, dan deteksi kerusakan dijelaskan di [Dokumentasi Teknis](DOKUMENTASI.md).

## Hubungannya dengan aplikasi

```mermaid
flowchart LR
    W[Browser] --> N[Next.js]
    N --> B[Backend]
    G[Pemindai CCTV] --> O
    B --> O[ai-server<br/>kontainer-ocr-api:4444]
    O --> R[rapidOCR.pt<br/>]
    O --> T[best_batang.pt]
```

`ai-server` tidak menyimpan apa pun dan tidak tersambung ke database. Ia menerima foto, lalu mengembalikan hasilnya. Yang menyimpan adalah backend.

## Isi `ai-server`

| File | Kegunaan |
|---|---|
| `api.py` | Pintu masuk program: memuat kedua model, menerima foto, dan menyusun jawabannya |
| `deteksi_ocr.py` | Membaca nomor, tipe, dan plat, serta memeriksa check digit |
| `batang.py` | Memeriksa tiang pintu di satu foto, termasuk foto truk dari jauh |
| `cek_locking_bar.py` | Rumus ukur lengkungan dan batas penilaian. Juga berisi kode training untuk Colab, yang tidak dijalankan di server |
| `requirements.txt` | Daftar library beserta versinya |
| `Dockerfile` | Cara membuat image. Build sengaja gagal kalau kode atau model tidak bisa dimuat |
| `models/rapidOCR.pt` | Model pencari letak nomor, tipe, dan plat (5,3 MB) |
| `models/best_batang.pt` | Model pencari tiang pintu (23 MB) |

Kode dan modelnya **belum ada di GitHub**. Salinannya hanya di server dan di laptop pengembang, jadi jangan hapus keduanya.

## Yang terjadi pada satu foto

```mermaid
flowchart TD
    A[Foto masuk ke /scan] --> B[rapidOCR.pt mencari letak<br/>nomor, tipe, dan plat]
    B --> C[RapidOCR membaca tulisannya]
    C --> D[Nomor diperiksa dengan check digit]
    D --> E[best_batang.pt mencari tiang pintu]
    E --> F[Lengkungan setiap tiang diukur]
    F --> G[Hasil dan foto bertanda dikirim balik]
```

- Foto diproses satu per satu, sekitar 7 detik per foto tanpa GPU. Foto berikutnya menunggu.
- Kalau pemeriksaan tiang gagal, nomor tetap dikirim dan `locking_bar` berisi `null`.

## Alamat API

| Metode | Alamat | Kegunaan |
|---|---|---|
| GET | `/health` | Memeriksa apakah program hidup |
| POST | `/scan` | Membaca nomor, tipe, dan plat, serta memeriksa tiang pintu |

Foto dikirim sebagai form dengan nama `file`, maksimal 15 MB. Lebih dari itu dijawab `413`. File yang bukan gambar dijawab `400`.

### Jawaban `/scan`

| Kolom | Isi |
|---|---|
| `status` | `VALID`, atau `PERLU CEK` beserta alasannya |
| `container_number` | Nomor tanpa tanda hubung, atau `null` kalau tidak terbaca |
| `container_id` | Nomor yang sama, dengan tanda hubung |
| `id_valid` | Apakah check digit-nya cocok |
| `iso_code`, `iso_desc` | Kode tipe, misalnya `22G1`, dan artinya |
| `trailer_plate`, `plate_state` | Plat, dan keadaannya: `read` (terbaca), `unclear` (kurang jelas), atau `absent` (tidak terlihat) |
| `confidence` | Tingkat keyakinan untuk `id`, `tipe`, dan `plat` |
| `locking_bar` | Status gabungan (`status`) dan daftar tiang (`bars`) |
| `catatan`, `cahaya` | Catatan pembacaan dan kondisi cahaya foto |
| `waktu`, `waktu_proses_ms` | Waktu pemeriksaan dan lamanya |
| `annotated_image` | Foto yang sudah diberi tanda |

Setiap tiang di `bars` berisi `no`, `status`, `alasan`, `lengkungan_persen`, `confidence`, dan `bbox` (letaknya di foto, dalam piksel).

## Penilaian tiang pintu

| Lengkungan dibanding panjang tiang | Status |
|---|---|
| Lebih dari 1% | `BENGKOK` |
| Lebih dari 0,6% sampai 1% | `CEK MANUAL` |
| Sampai 0,6% | `LURUS` |

- `CEK MANUAL` juga dipakai kalau bentuknya tidak bisa diukur, atau tiangnya hanya terlihat sebagian dan modelnya kurang yakin.
- Status gabungan mengikuti yang terburuk. Satu tiang bengkok membuat statusnya `BENGKOK`. Kalau tidak ada tiang yang ditemukan, statusnya `CEK MANUAL`.
- Di foto dari jauh, tiangnya terlalu tipis sehingga bengkok halus tidak terlihat.
- Batasnya ada di `BATAS` dan `RAGU` dalam `cek_locking_bar.py`.

**Petugas tetap harus memeriksa tiangnya sendiri.** Alasannya ada di hasil uji di bawah.

## Hasil training dan uji

### Pencari letak nomor (`rapidOCR.pt`)

Modelnya YOLO26n, diuji dengan 27 foto validasi:

| Yang dicari | Jumlah | Precision | Recall | mAP50 | mAP50-95 |
|---|---|---|---|---|---|
| Nomor (`container_id`) | 27 | 0,995 | 1 | 1 | 0,891 |
| Tipe (`container_type`) | 27 | 1 | 0,957 | 1 | 0,892 |
| Keduanya | 54 | 0,997 | 0,979 | 1 | 0,892 |

- **Precision** 0,997 berarti hampir semua yang ditandai memang benar. **Recall** 0,979 berarti hampir semua yang ada berhasil ditemukan.
- Angka ini menilai **letak kotaknya**, bukan ketepatan membaca hurufnya. Pembacaan dilakukan RapidOCR dan belum diukur di sini.
- Model juga mencari plat (`vehicle_plate`), tetapi plat tidak ada di hasil validasi ini. Jadi ketepatannya belum diketahui.
- 27 foto masih sedikit. Uji lagi dengan foto dari kamera gate.

### Tiang bengkok (`best_batang.pt`)

Catatan uji dari pengembang:

| Bengkok sebenarnya | Hasil |
|---|---|
| 0% (lurus) | 20 dari 20 `LURUS` |
| 0,5% | Kebanyakan masih `LURUS` |
| 1% | Semua tertangkap: sebagian `BENGKOK`, sisanya `CEK MANUAL` |
| 1,5% ke atas | 20 dari 20 `BENGKOK` |

Tiang bengkok di dataset ternyata lebih halus dari itu, yaitu 0,23% sampai 0,64%. Kalau lengkungannya diukur dari garis yang ditandai manual, hasil setiap batas adalah:

| Batas `BENGKOK` | Tiang bengkok yang tertangkap | Tiang lurus yang salah dituduh |
|---|---|---|
| Lebih dari 1% (sekarang) | 0 dari 5 | 1 dari 104 |
| Lebih dari 0,5% | 4 dari 5 | 8 dari 104 |

Contoh tiang bengkoknya baru 5, jadi angka ini belum cukup untuk memastikan batas terbaik.

## Memperbarui `ai-server`

Lakukan saat tidak ada yang sedang scan. Ganti `vBARU` dan `vLAMA` dengan nomor versinya. Versi yang berjalan sekarang `v4`.

1. Salin file yang berubah ke folder `ai-server`. Untuk mengganti model, nama file dan nama kelasnya harus tetap sama.
2. Dari folder `ai-server`, buat image baru. Program yang berjalan belum berubah:

   ```bash
   sudo docker build -t kontainer-ocr-api:vBARU .
   ```

3. Coba dulu di port lain yang hanya bisa dibuka dari server:

   ```bash
   sudo docker run -d --name ocr-uji -p 127.0.0.1:4450:4444 kontainer-ocr-api:vBARU && sleep 15 && curl -s http://127.0.0.1:4450/health
   ```

   Jawabannya harus `{"status":"healthy"}`. Coba juga satu foto:

   ```bash
   curl -s -F "file=@FOTO.jpg" http://127.0.0.1:4450/scan | cut -c1-600
   ```

4. Hapus container percobaan:

   ```bash
   sudo docker rm -f ocr-uji
   ```

5. Ganti yang lama. Scan berhenti sekitar 15 detik:

   ```bash
   sudo docker create --name ocr-baru --restart unless-stopped --network scanner-network -p 4444:4444 kontainer-ocr-api:vBARU && sudo docker network connect --alias ocr-api --alias kontainer-ocr-api ocr_default ocr-baru && sudo docker stop kontainer-ocr-api && sudo docker rename kontainer-ocr-api kontainer-ocr-api-vLAMA && sudo docker rename ocr-baru kontainer-ocr-api && sudo docker start kontainer-ocr-api && sleep 15 && curl -s http://localhost:4444/health
   ```

Nama container harus tetap `kontainer-ocr-api`, karena backend dan pemindai CCTV mencarinya dengan nama itu.

## Kalau ada masalah

| Yang terjadi | Yang dilakukan |
|---|---|
| Foto tidak bisa dianalisis | Periksa `sudo docker ps`. `kontainer-ocr-api` harus `Up` |
| Ingin tahu penyebabnya | `sudo docker logs --tail 50 kontainer-ocr-api` |
| Build gagal dengan pesan `Model OCR salah` | File `rapidOCR.pt` tertukar dengan model lain |
| Nomor terbaca, tetapi tiang kosong | Cari `Cek tiang pintu gagal` di log |
| Scan lama | Foto diproses bergantian. Tunggu antreannya selesai |

## Yang belum selesai

- Kode dan model `ai-server` belum ada di GitHub.
- API ini belum memakai login. Port 4444 perlu ditutup dari luar.
- Model tiang pintu perlu lebih banyak foto tiang bengkok.
