# Dokumentasi AI Server

`ai-server` adalah program AI yang membaca nomor kontainer, tipe, dan plat, sekaligus memeriksa tiang pintu dari foto belakang kontainer. Keadaannya per 28 Desember 2026.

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
    E --> R[ROI: temuan di luar pintu dibuang]
    R --> F[Lengkungan setiap tiang diukur]
    F --> G[Hasil dan foto bertanda dikirim balik]
```

- Foto diproses satu per satu tanpa GPU, umumnya 1 sampai 6 detik per foto. Foto berikutnya menunggu. Hasil ukurnya ada di [Kecepatan](#kecepatan-before-dan-after).
- Kalau pemeriksaan tiang gagal, nomor tetap dikirim dan `locking_bar` berisi `null`.

### Aturan membaca nomor, tipe, dan plat

- **Nomor** boleh ditulis sebaris (`TAKU 253622 0`) atau dua baris, dengan angka tepat di bawah hurufnya.
- **Check digit** dihitung dari 4 huruf dan 6 angka dengan rumus ISO 6346. Kalau angka di pintu berbeda dari hitungannya, nomornya tetap ditampilkan seperti yang tertulis, tetapi berwarna merah dan `id_valid` bernilai `false`. Program tidak menggantinya sendiri, karena yang salah bisa angka mana saja.
- **Tipe** tetap dicari walaupun nomornya tidak terbaca, asal tertulis utuh dan jelas.
- **Plat** yang tidak ditemukan model tetap diambil kalau terbaca di bawah nomor kontainer. Hasilnya selalu `unclear`, jadi petugas perlu memeriksanya.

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
- Kalau minimal dua pengukuran melihat lengkungan tetapi pengukuran lainnya tidak, statusnya `CEK MANUAL`.
- Status gabungan mengikuti yang terburuk. Satu tiang bengkok membuat statusnya `BENGKOK`. Kalau tidak ada tiang yang ditemukan, statusnya `CEK MANUAL`.
- Di foto dari jauh, tiangnya terlalu tipis sehingga bengkok halus tidak terlihat.
- Batasnya ada di `BATAS` dan `RAGU` dalam `cek_locking_bar.py`.

### Region of Interest (ROI): hanya pintu yang dinilai

ROI adalah bagian foto yang dianggap penting. Di sini ROI-nya pintu kontainer. Tanpa ROI, tiang gerbang ikut dianggap tiang pintu karena sama-sama panjang dan lurus.

ROI dihitung ulang di setiap foto dari letak nomor kontainer, bukan digambar tetap di layar. Jadi tidak ada yang perlu diatur ulang kalau kamera atau tempatnya berubah.

```mermaid
flowchart TD
    A[Tiang dicari di seluruh foto] --> B{Nomor kontainer terbaca?}
    B -- Ya --> C[ROI dihitung dari letak dan lebar nomor]
    B -- Tidak --> D{Ada 3 sampai 4 tiang yang sejajar,<br/>hampir sama tinggi, dan berdekatan?}
    D -- Ya --> E[Letak pintu ditebak dari susunan tiang itu]
    D -- Tidak --> F[Semua temuan tetap ditampilkan]
    C --> G[Temuan di luar pintu dibuang]
    E --> G
    G --> H[Lengkungan setiap tiang diukur]
    F --> H
```

Ukuran ROI memakai lebar nomor kontainer (`w`) sebagai satuan:

| Arah | Nomor satu baris | Nomor dua baris |
|---|---|---|
| Kiri | 2,6 `w` dari sisi kanan nomor | 3,64 `w` dari sisi kiri nomor |
| Kanan | 0,35 `w` dari sisi kanan nomor | 3,64 `w` dari sisi kanan nomor |
| Atas | 0,6 `w` dari sisi atas nomor | 0,84 `w` dari sisi atas nomor |
| Bawah | 2,6 `w` dari sisi atas nomor | 3,64 `w` dari sisi atas nomor |

Nomor satu baris ada di kanan atas pintu, jadi ROI-nya melebar ke kiri. Nomor dua baris bisa ada di daun pintu kiri atau kanan, jadi ROI-nya melebar ke dua arah. Temuan dipakai kalau titik tengahnya ada di dalam ROI.

Untuk foto truk dari jauh, yaitu lebar nomornya kurang dari 30% lebar foto, ada langkah tambahan:

1. Area pintu dipotong lalu diperbesar, supaya tiang yang tipis lebih mudah ditemukan dan diukur.
2. Paling banyak 4 tiang yang dipakai, yaitu yang jaraknya paling teratur. Tepi pintu yang mirip tiang dibuang.
3. Setiap tiang diukur beberapa kali dan dipakai nilai tengahnya, supaya satu ukuran yang meleset tidak menentukan hasil.

Batasnya:

- Kalau nomor tidak terbaca dan susunan tiangnya tidak ditemukan, atau tidak ada temuan sama sekali di dalam ROI, benda lain masih bisa ikut ditandai.
- ROI hanya dipakai untuk tiang pintu. Nomor, tipe, dan plat dicari oleh `rapidOCR.pt`.
- Angka di tabel ditentukan dari foto dan video uji, belum dari rekaman gate asli.

Kodenya ada di `batang.py`: `daerah_pintu` (ukuran ROI), `di_pintu` (membuang temuan di luar pintu), `kelompok_pintu` (kalau nomor tidak terbaca), dan `periksa_daun_pintu` (potong dan perbesar).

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
- Angka ini menilai **letak kotaknya**, bukan ketepatan membaca hurufnya. Ketepatan membacanya ada di bagian berikut.
- Model juga mencari plat (`vehicle_plate`), tetapi plat tidak ada di hasil validasi ini. Jadi ketepatannya belum diketahui.
- 27 foto masih sedikit. Uji lagi dengan foto dari kamera gate.

### Ketepatan membaca

Diuji dengan 99 foto yang jawabannya sudah diketahui:

| Yang dibaca | Benar |
|---|---|
| Nomor kontainer | 99 dari 99 |
| Tipe | 98 dari 99. Satu yang gagal, tulisannya rusak |

Fotonya diambil dari dekat, nomornya sebaris, dan tidak ada platnya. Jadi angka ini belum mewakili foto dari kamera gate.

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

Uji foto truk dari jauh (versi 5, dari dua video buatan AI, bukan rekaman gate asli):

| Yang diuji | Hasil |
|---|---|
| 9 gambar truk, 36 tiang lurus | 34 `LURUS`, 2 `CEK MANUAL`, 0 `BENGKOK`. Tidak ada benda di luar pintu yang ditandai |
| 2 gambar yang tiangnya sengaja dilengkungkan, 32 tiang | 26 `BENGKOK`, 6 `CEK MANUAL`, 0 `LURUS` |

Di gambar video yang truknya paling dekat, dua tiang yang tampak lurus masih `CEK MANUAL`. Di dua foto truk lama, 3 tiang yang tadinya `LURUS` menjadi `CEK MANUAL`, karena aturannya dibuat lebih hati-hati.

## Kecepatan: before dan after

Diukur 28 Desember 2026 di server 8 inti CPU tanpa GPU. Foto belakang diperiksa OCR dan `damage-ocr` bersamaan, jadi lama tunggunya mengikuti yang paling lama.

| Yang diukur | Before | After | Perubahan |
|---|---|---|---|
| **Foto belakang, total** | **13,4 detik** | **5,8 detik** | **-57%** |
| OCR dan tiang, saat bersamaan | 13,3 detik | 5,8 detik | -56% |
| AI kerusakan, saat bersamaan | 12,3 detik | 4,2 detik | -66% |
| OCR dan tiang, sendirian | 5,0 detik | 5,2 detik | Hampir sama |
| AI kerusakan foto belakang, sendirian | 2,8 detik | 3,3 detik | Sedikit lebih lambat |
| Foto kiri dari jauh | 1,4 detik | 1,5 detik | Hampir sama |

```mermaid
flowchart LR
    A[Awal<br/>berebut 8 inti<br/>13,4 detik] --> B[OCR 4 inti<br/>kerusakan 4 inti<br/>11,5 detik]
    B --> C[OCR 8 inti<br/>kerusakan 4 inti<br/>9,2 detik]
    C --> D[OCR v6 4 inti<br/>kerusakan 4 inti<br/>5,8 detik]
```

**Penyebab lambatnya** adalah OCR dan AI kerusakan yang berebut inti CPU. Jaringan (sekitar 4 milidetik) dan web tidak bermasalah.

**Yang diubah:**

1. CPU dibagi: OCR memakai inti 0-3, `damage-ocr` memakai inti 4-7.
2. Jumlah thread RapidOCR mengikuti inti yang boleh dipakai container (`deteksi_ocr.py`). Sebelumnya, OCR yang dibatasi 4 inti malah melambat dari 5,0 menjadi 10,3 detik.
3. Hitungan posisi tiang hanya menyisir area tiangnya, bukan seluruh foto (`titik_mask` di `cek_locking_bar.py`).

Hasil bacanya tidak berubah: nomor, tipe, plat, dan status tiang versi 5 dan 6 sama persis di 5 foto.

**Batas pengukuran ini:**

- Satu foto belakang dan satu foto kiri, masing-masing diukur 2 sampai 3 kali, langsung ke layanan AI tanpa lewat web. Satu scan foto belakang lewat dashboard butuh 6,3 detik.
- Before diukur setelah `damage-ocr` memakai model baru. Model lama lebih ringan, tetapi gabungannya dengan OCR tidak pernah diukur.
- Foto dinding dari dekat lebih lama, sekitar 10 detik sebelum CPU dibagi, dan belum diukur ulang.

**Mengukur sendiri:** di halaman **Upload photos** tekan F12, buka tab **Network**, pilih **Fetch/XHR**, lalu klik **Analyse photo**. Kolom **Time** di baris `scan` adalah waktu OCR dan tiang, dan di baris `detect` adalah waktu AI kerusakan.

## Memperbarui `ai-server`

Lakukan saat tidak ada yang sedang scan. Ganti `vBARU` dan `vLAMA` dengan nomor versinya. Versi yang berjalan sekarang `v6`.

**Pembagian CPU.** Server punya 8 inti. OCR memakai inti 0-3 dan `damage-ocr` memakai inti 4-7, karena foto belakang diperiksa keduanya bersamaan. Tanpa pembagian ini keduanya berebut dan scan jauh lebih lambat. Jadi `--cpuset-cpus` wajib ditulis lagi setiap kali container dibuat ulang: `0-3` untuk OCR, `4-7` untuk `damage-ocr`.

1. Salin file yang berubah ke folder `ai-server`. Untuk mengganti model, nama file dan nama kelasnya harus tetap sama.
2. Dari folder `ai-server`, buat image baru. Program yang berjalan belum berubah:

   ```bash
   sudo docker build -t kontainer-ocr-api:vBARU .
   ```

3. Coba dulu di port lain yang hanya bisa dibuka dari server:

   ```bash
   sudo docker run -d --name ocr-uji --cpuset-cpus 0-3 -p 127.0.0.1:4450:4444 kontainer-ocr-api:vBARU && sleep 40 && curl -s http://127.0.0.1:4450/health
   ```

   Jawabannya harus `{"status":"healthy"}`. Coba juga satu foto:

   ```bash
   curl -s -F "file=@FOTO.jpg" http://127.0.0.1:4450/scan | cut -c1-600
   ```

4. Hapus container percobaan:

   ```bash
   sudo docker rm -f ocr-uji
   ```

5. Ganti yang lama. Scan berhenti kurang dari 1 menit:

   ```bash
   sudo docker create --name ocr-baru --restart unless-stopped --network scanner-network --cpuset-cpus 0-3 -p 4444:4444 kontainer-ocr-api:vBARU && sudo docker network connect --alias ocr-api --alias kontainer-ocr-api ocr_default ocr-baru && sudo docker stop kontainer-ocr-api && sudo docker rename kontainer-ocr-api kontainer-ocr-api-vLAMA && sudo docker rename ocr-baru kontainer-ocr-api && sudo docker start kontainer-ocr-api && sleep 40 && curl -s http://localhost:4444/health
   ```

Nama container harus tetap `kontainer-ocr-api`, karena backend dan pemindai CCTV mencarinya dengan nama itu.

## Kalau ada masalah

| Yang terjadi | Yang dilakukan |
|---|---|
| Foto tidak bisa dianalisis | Periksa `sudo docker ps`. `kontainer-ocr-api` harus `Up` |
| Ingin tahu penyebabnya | `sudo docker logs --tail 50 kontainer-ocr-api` |
| Build gagal dengan pesan `Model OCR salah` | File `rapidOCR.pt` tertukar dengan model lain |
| Nomor terbaca, tetapi tiang kosong | Cari `Cek tiang pintu gagal` di log |
| Nomor terbaca tetapi merah | Bandingkan dengan foto. Kalau bacaannya sama, check digit yang tertulis di pintu memang tidak cocok |
| Scan lama | Foto diproses bergantian. Tunggu antreannya selesai |

## Yang belum selesai

- Kode dan model `ai-server` belum ada di GitHub.
- API ini belum memakai login. Port 4444 perlu ditutup dari luar.
- Model tiang pintu perlu lebih banyak foto tiang bengkok.
