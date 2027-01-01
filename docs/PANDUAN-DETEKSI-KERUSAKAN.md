# Panduan Deteksi Kerusakan: karat dan penyok

Untuk rekan tim yang ingin memakai atau menyesuaikan hasil branch `damage-detection` di project masing-masing. Ditulis 27 Desember 2026, berdasarkan kode di branch ini dan Damage-API yang sedang berjalan.

Dokumen lain: [Dokumentasi Teknis](DOKUMENTASI.md) untuk seluruh sistem, [Panduan Pengguna](PANDUAN-PENGGUNA.md) untuk cara memakai aplikasinya.

## Mulai dari sini

| Kebutuhan Anda | Baca |
|---|---|
| Tahu apa saja yang berubah | [1. Yang dikembangkan](#1-yang-dikembangkan) |
| Paham cara karat dan penyok dideteksi | [3. Karat](#3-alur-deteksi-karat) dan [4. Penyok](#4-alur-deteksi-penyok) |
| Memakai file `.pt` | [2. File model](#2-file-model-pt) |
| Memanggil deteksi dari project lain | [6. Memanggil Damage-API](#6-memanggil-damage-api) |
| Menggabungkan branch ini | [7. Menyesuaikan ke project Anda](#7-menyesuaikan-ke-project-anda) |

Tiga hal yang paling sering membuat hasil keliru:

1. **Jangan memanggil `.pt` langsung pada foto utuh.** Model dilatih pada potongan 640 px dari foto setinggi sekitar 566 px. Tanpa langkah yang sama, persentase karat dan jumlah penyoknya berubah.
2. **Tandai sudut kontainer** kalau foto memuat latar belakang. Tanpa sudut, seluruh foto dianggap kontainer dan persentase karatnya menjadi terlalu kecil.
3. **Jangan memakai ambang keyakinan 0,5.** Ambang model ini 0,10 untuk karat dan 0,24 untuk penyok. Dengan 0,5 sebagian besar temuan hilang.

Sistem ini hanya dibuat dan diuji untuk **kontainer TANTO**.

## 1. Yang dikembangkan

```mermaid
flowchart LR
    B[Browser<br/>Upload photos] --> N[Next.js<br/>/api/ai/detect]
    N -- cek login dan peran --> F[Backend FastAPI<br/>/auth/me]
    N -- foto, sisi, sudut --> D[Damage-API<br/>port 4446]
    D --> R[rust.pt]
    D --> P[dent_0 + dent_1 + dent_2.pt]
    D --> W[wall.pt]
    N -- hasil --> B
    B --> C[Final check]
    C --> S[(Database)]
```

| Bagian | Fungsi | Lokasi |
|---|---|---|
| Damage-API | Menjalankan semua model, satu foto satu permintaan | Folder [`Damage-API/`](../Damage-API/) di repository ini, tanpa file `.pt` |
| Perantara deteksi | Memeriksa login dan peran, lalu meneruskan foto | `detectDamage` di `src/lib/backend.ts` |
| Penanda area kontainer | Petugas menandai 4 sudut kontainer di foto | `src/components/DetectionArea.tsx` |
| Aturan karat | Panel 2 × 2, batas karat, ukuran nyata, baru atau lama | `src/lib/rust.ts` |
| Aturan penyok | Keparahan dari luas dan perkiraan kedalaman | `src/lib/dent.ts` |
| Jenis kerusakan | Pengelompokan, filter, dan penjelasan harga | `src/lib/damage-class.ts`, `src/components/DamageBreakdown.tsx`, `src/components/inspection/DamageClasses.tsx` |
| Final check | Temuan diperiksa satu per satu sebelum disetujui | `src/app/review/page.tsx`, `src/lib/final-check.ts`, `src/components/ReviewPhoto.tsx` |
| Tampilan karat | Garis tepi karat dan persentase per panel | `src/components/RustOverlay.tsx`, `src/components/PanelLog.tsx` |
| Batas karat | Slider 1 sampai 50% di halaman Repair rates | `src/app/sync/page.tsx`, `rustLimitPct` di `backend/app/api/rates.py` |

Keadaan tiap jenis kerusakan:

| Jenis | Model | Sisi yang diperiksa |
|---|---|---|
| Karat | Siap | Kiri, kanan, atap. Sisi belakang menunggu metode sendiri |
| Penyok | Siap | Semua sisi |
| Lubang | Uji coba | Kiri, kanan, atap. Biayanya baru dihitung setelah dikonfirmasi orang di Final check |
| Goresan | Uji coba | Kiri, kanan, atap. Harganya dari panjang goresan, dan baru dihitung setelah dikonfirmasi orang di Final check |

## 2. File model `.pt`

File `.pt` berisi bobot model YOLO26 hasil latihan. Ukurannya sekitar 135 MB seluruhnya dan **tidak disimpan di repository ini**. Mintalah ke pemilik modul deteksi, atau salin dari folder `kontainer-api/Damage-API/models/` di server, lalu taruh di `Damage-API/models/`. Git mengabaikan isi folder itu, jadi `.pt` tidak ikut ter-commit.

| File | Tugas | Dilatih dari | Hasil |
|---|---|---|---|
| `rust.pt` | Segmentasi | `yolo26s-seg` | Garis tepi setiap bercak karat, kelas `rust` |
| `dent_0.pt`, `dent_1.pt`, `dent_2.pt` | Deteksi | `yolo26s` | Kotak setiap penyok, kelas `dent`. Ketiganya dipakai bersama |
| `hole.pt` | Deteksi | `yolo26s` | Kotak setiap lubang, kelas `hole`. Masih uji coba |
| `scratch.pt` | Segmentasi | `yolo26s-seg` | Bentuk setiap goresan, kelas `scratch`. Hanya dipakai untuk mengukur panjangnya. Masih uji coba |
| `wall.pt` | Segmentasi | `yolo26n-seg` | Area dinding kontainer. Bukan model kerusakan, hanya pembantu |

Asal file di hasil pelatihan:

- `rust.pt` adalah `unlimited_best.pt`, yaitu hasil ronde ke-2. Ronde pertama dilatih dari label manual. Dua ronde berikutnya menambah karat yang terlewat dilabel, yang ditemukan sendiri oleh model.
- `dent_0` sampai `dent_2` adalah `teacher_fold0` sampai `teacher_fold2`. Foto latihan dibagi tiga, dan setiap model dilatih dengan pembagian yang berbeda.

Cocokkan file yang Anda terima dengan `sha256sum *.pt`:

```text
bd1ff9d930adac2b075ba5bb91d37d37be03710c3d435a70a84363a55c5c4afc  rust.pt
dd123b1549275b2e029a2f984d9289b8d1996562e899c931efbd99547e1201b8  dent_0.pt
f949171d3ee031b3286f452f125f1b679effe3bee9b04e8c1922246bda28252e  dent_1.pt
f4f7849f16cdc88b388bc66b9b452b7e7492be93947a631ea85d6093b99190d2  dent_2.pt
57022fb7a929ce6ae8efe8dd85dfc42c3873b5033b71c0c9798f026183cb2959  wall.pt
0d58ac957ef2a2b871bd18891978ab1ea349c0d624850fb2f758a327fb0d0088  hole.pt
30cb9d63f0aa0087487defc32265c0fbf9f35ecc5432383f174bd58a756e9b54  scratch.pt
```

File `.pt` bisa menjalankan kode saat dibuka. Jangan memuat `.pt` dari sumber yang tidak dikenal.

### Bagaimana `.pt` dimuat

Damage-API memuat semua model **sekali saat menyala**, menurut `config.yaml`, lalu memakainya untuk setiap foto:

```python
from ultralytics import YOLO

net = YOLO("models/rust.pt")   # net.task harus "segment", net.names berisi "rust"
```

Saat dimuat, tugas dan nama kelas di `.pt` dicocokkan dengan `config.yaml`. Untuk model penyok, yang diperiksa hanya apakah ketiga filenya ada. Status setiap model tampil di `/models`:

| Status | Arti |
|---|---|
| `ready` | Dipakai |
| `waiting` | File belum ada di `models/`. Model lain tetap berjalan |
| `error` | File ada tetapi gagal dimuat, atau isinya tidak cocok dengan `config.yaml` |

### Bagaimana `.pt` dipanggil

Ini pemanggilan yang dipakai. `crop` adalah potongan foto 640 × 640 px dalam urutan warna BGR (bawaan OpenCV):

```python
# Karat (models.py): masker per bercak
r = net.predict(crop, imgsz=1024, conf=0.10, retina_masks=True, max_det=300, verbose=False)[0]
masks = r.masks.data.cpu().numpy() > 0.5      # r.masks bernilai None kalau tidak ada karat

# Penyok (dent.py): dipanggil untuk ketiga model, ambang akhirnya diterapkan setelah digabung
r = net.predict(crop, imgsz=1024, conf=0.02, max_det=300, verbose=False)[0].boxes
kotak, skor = r.xyxy.cpu().numpy(), r.conf.cpu().numpy()

# Dinding (wall.py): seluruh foto, dipaksa menjadi 640 x 260
r = net.predict(cv2.resize(img, (640, 260), interpolation=cv2.INTER_AREA),
                imgsz=320, conf=0.1, retina_masks=True, verbose=False)[0]
```

Pemanggilan ini hanya satu langkah dari alur. Langkah sebelum dan sesudahnya ada di bagian 3 dan 4, dan sama pentingnya.

Hal teknis yang perlu diperhatikan:

- Pakai `ultralytics==8.4.251`, versi yang dipasang di Damage-API.
- Satu objek `YOLO` tidak aman dipakai beberapa thread sekaligus. Damage-API menguncinya dengan `threading.Lock`.
- Damage-API berjalan di CPU. Satu foto 1453 × 549 px dengan karat dan penyok selesai dalam 3 detik di server.
- Ultralytics berlisensi AGPL-3.0. Periksa kewajibannya sebelum dipakai di produk tertutup.

### Persiapan foto, sekali untuk semua model

Ada di `prepare.py`. Batasnya di bagian `prepare` pada `config.yaml`.

1. **Potong area kontainer** menurut 4 sudut. Tanpa sudut, dipakai seluruh foto.
2. **Periksa kualitas.** Foto yang buram, hampir tidak terlihat, atau yang kontainernya kurang dari 400 px tingginya diberi alasan foto ulang di `photo.retake`. Foto tetap diperiksa.
3. **Perbaiki cahaya**, hanya kalau foto terlalu gelap atau pudar. Pada foto normal, perubahan apa pun membuat hasil model lebih buruk.
4. **Perkecil** menjadi setinggi 566 px, yaitu ukuran foto latihan, kalau tingginya lebih dari 1,15 kali itu.
5. **Cari dinding** dengan `wall.pt`. Kalau sudut sudah ditandai petugas, sudut itulah yang dipakai.

Kirim foto asli. Jangan memakai foto yang sudah diolah untuk cuaca, karena karat dinilai dari warnanya.

## 3. Alur deteksi karat

Karat dinilai dari **persentase karat per panel**, bukan per bercak. Setiap sisi dibagi 2 × 2:

```text
+----------------+----------------+
| 1  kiri atas   | 2  kanan atas  |      Sisi kiri  : L1 L2 L3 L4
+----------------+----------------+      Sisi kanan : R1 R2 R3 R4
| 3  kiri bawah  | 4  kanan bawah |      Atap       : T1 T2 T3 T4
+----------------+----------------+
```

Kode ini hanya untuk karat. Penyok dan jenis lain tidak dicatat per panel.

### Di Damage-API

| Langkah | Yang dilakukan | Kode |
|---|---|---|
| 1. Potong | Foto dipotong menjadi 640 px dengan tumpang tindih 25% | `tiles` di `models.py` |
| 2. Deteksi | `rust.pt` memberi masker setiap bercak, ambang 0,10 | `DamageModel._run` |
| 3. Gabung | Masker yang bertumpuk disatukan, jadi satu piksel tidak dihitung dua kali. Bagian di luar sudut kontainer dibuang | `_segment_findings` di `pipeline.py` |
| 4. Cek warna | Bercak dibuang kalau kurang dari 30% pikselnya berwarna karat | `colour_check` |
| 5. Tambah menurut warna | Area karat besar yang terlewat model ditambahkan. Hanya di dinding, tanpa 5% bagian atas dan 10% bagian bawah, karena rel bawah mirip karat | `colour_fill`, `rust_patches` di `wall.py` |
| 6. Luruskan | Hasilnya diluruskan menurut sudut, seolah foto diambil dari depan | `Region.flatten` di `geometry.py` |
| 7. Hitung | Persentase piksel karat di setiap panel | `_segment_findings` |

Langkah 4 dan 5 dilewati kalau lebih dari 35% kontainer berwarna seperti karat, karena berarti catnya memang merah atau cokelat.

Warna karat pada langkah 4, dalam HSV OpenCV: hue 0–22 atau 170–179, saturasi minimal 60, kecerahan 40–235.

### Di web

1. `toRustScan` mengubah hasil menjadi persen ukuran foto. Panel dinilai dengan batas dari Repair rates, **bukan** `threshold_pct` di jawaban Damage-API.
2. `rustOnSide` membuat **satu temuan seluas panel** untuk setiap panel yang melebihi batas. Panel di bawah batas tidak menjadi temuan.
3. Keparahannya **moderate**, atau **major** mulai 20% karat.
4. Luas panel adalah luas sisi menurut kode ISO dibagi 4.
5. Biaya = luas panel × tarif × faktor keparahan.

Contoh untuk `22G1` (20 kaki), panel dengan 4,95% karat dan batas 2%:

```text
Luas sisi    605,8 cm x 259,1 cm = 156.962,8 cm2
Luas panel   156.962,8 / 4       = 39.240,7 cm2
Biaya        39.240,7 x Rp95 x 1,45 = Rp5.405.406
```

### Karat baru atau lama

`rustPanelAge` membandingkan persentase panel yang sama di scan sebelumnya:

| Scan sebelumnya | Hasil |
|---|---|
| Sudah melebihi batas | Lama |
| Di bawah batas, naik 2 poin atau lebih | **Baru**, ditagihkan |
| Di bawah batas, naik kurang dari 2 poin | Lama, karena selisih sekecil itu bisa berasal dari kesalahan model |
| Persentasenya tidak diketahui | Dicocokkan menurut letak temuan, atau ditandai belum pasti |

### Seberapa akurat

Hasil pada 20 foto uji, dari laporan pelatihan:

| Ukuran | Nilai |
|---|---|
| Dice piksel | 0,63 |
| Karat berlabel yang tertangkap | 66% |
| Rata-rata kesalahan luas | 1,0 poin persen dari luas foto |

Label foto ujinya belum lengkap, jadi Dice adalah batas bawah. Angka ini untuk model saja, tanpa cek warna dan tambahan menurut warna. Karat masih bagian yang paling perlu diperbaiki, terutama dengan melabel ulang foto latihan.

## 4. Alur deteksi penyok

Penyok dinilai **satu per satu**, sebagai kotak.

### Di Damage-API

| Langkah | Yang dilakukan | Kode |
|---|---|---|
| 1. Potong | Foto dipotong menjadi 640 px dengan tumpang tindih 160 px, supaya penyok kecil tetap terlihat | `_starts` di `dent.py` |
| 2. Deteksi | Ketiga model memeriksa setiap potongan dengan ambang rendah, 0,02 | `_tiles` |
| 3. Buang kotak terpotong | Kotak kecil yang terpotong tepi dibuang, karena potongan di sebelahnya melihat penyok itu utuh | `_tiles` |
| 4. Hapus kembar | Kotak dibuang kalau IoU-nya di atas 0,5, atau 85% kotak kecilnya tertutup | `merge` |
| 5. Gabungkan suara | Kotak dari ketiga model yang IoU-nya di atas 0,45 menjadi satu | `fuse` |
| 6. Ambang akhir | Skor gabungan harus 0,24 atau lebih | `_run` |
| 7. Buang di luar dinding | Titik tengah penyok harus berada di dinding kontainer | `_run`, memakai `wall.pt` |
| 8. Perkirakan kedalaman | Dari perbedaan terang dan gelap di dalam kotak | `dent_relief` di `depth.py` |

**Skor gabungan** adalah jumlah skor ketiga model dibagi 3. Model yang tidak melihat penyok itu dihitung 0:

```text
Ketiga model melihatnya     (0,40 + 0,30 + 0,35) / 3 = 0,35   dipakai
Hanya satu yang melihatnya  (0,60 + 0 + 0) / 3       = 0,20   dibuang
```

Karena itu skor penyok wajar terlihat rendah. Skor 0,35 di sini tidak sama artinya dengan 0,35 dari satu model.

**Perkiraan kedalaman** memakai bayangan. Pelat yang penyok tampak lebih terang atau lebih gelap dari sekitarnya. Karat, tulisan putih, dan celah foto diabaikan dulu. Hasilnya `relief`, yaitu kedalaman dibanding sisi pendek penyok, paling besar 0,25:

```text
kedalaman (mm) = relief x sisi pendek penyok (cm) x 10
```

**Ini perkiraan, bukan hasil ukur.** Faktor `shading_gain` (3,0) belum dikalibrasi. Untuk menentukannya, ukur sekitar 10 penyok asli dengan alat ukur.

### Di web

1. `toFindings` mengubah hasil menjadi temuan, lalu `sizeDamage` menghitung ukuran nyatanya saat scan disimpan.
2. `gradeDent` menentukan keparahan dari luas. Batasnya bisa diubah di Repair rates.
3. Penyok naik satu tingkat kalau perkiraan kedalamannya 35 mm atau lebih.
4. Keparahan yang sudah dipilih petugas tidak ditimpa.
5. Kalau petugas mengisi kedalaman hasil ukur, harga diambil dari daftar menurut kedalaman, bukan dari luas.

| Luas | Keparahan | Faktor |
|---|---|---|
| Di bawah 600 cm² | Minor, dianggap keausan wajar | 1,00 |
| 600 sampai 2.500 cm² | Moderate | 1,45 |
| Di atas 2.500 cm² | Major | 2,10 |

Contoh nyata dari foto uji: luas 811,3 cm² berarti moderate. Perkiraan kedalamannya 40 mm, jadi naik menjadi major.

```text
811,3 x Rp135 x 2,10 = Rp230.004
```

### Penyok baru atau lama

- Kalau sudut kontainer ditandai di **kedua** foto, penyok dicocokkan di permukaan kontainer. Tumpang tindih 0,3 atau lebih berarti penyok yang sama.
- Kalau tidak, penyok dianggap sama saat jarak titik tengahnya paling jauh 15% ukuran foto.

### Seberapa akurat

Gabungan tiga model ini **belum punya angka akurasi sendiri** pada foto uji. Laporan pelatihan yang ada menilai model lain (v1 dan v2). Yang sudah dibuktikan hanya bahwa Damage-API memberi kotak yang sama dengan skrip asalnya, lewat `tests/check_dent.py` pada 4 foto, tanpa perbaikan cahaya. Pada satu foto uji yang pudar, perbaikan cahaya menaikkan jumlah penyok dari 4 menjadi 20, dan belum dipastikan mana yang benar. Karena itu setiap penyok yang penting tetap diperiksa di Final check.

## 5. Setelah deteksi: Final check

Setiap model hanya mencari satu jenis kerusakan. Penyok yang berkarat bisa ditemukan dua kali, dan memang dibiarkan: Final check menampilkan keduanya sebagai kerusakan di tempat yang sama.

1. Temuan yang **harus dilihat satu per satu**: yang akan ditagih, moderate, major, lubang, goresan yang punya harga, dan temuan AI dengan keyakinan di bawah 0,35. Sisanya bisa dikonfirmasi bersama.
2. Petugas bisa mengonfirmasi, menolak, mengganti jenis, membetulkan garis karat, atau menambah kerusakan yang terlewat.
3. Kalau garis karat dibetulkan, `editRust` menghitung ulang persentase panelnya.
4. Setiap sisi harus dilihat sekali untuk mencari kerusakan yang terlewat.
5. **Hanya supervisor** yang bisa menyetujui atau menandai scan.

Yang ditagihkan hanya kerusakan baru yang bukan keausan wajar, kecuali petugas memutuskan lain.

**Garis karat, persentase per panel, perkiraan kedalaman, garis goresan, dan kemajuan Final check hanya tersimpan di browser** (`localStorage`, 30 scan terakhir). Di komputer lain, temuan dan harganya tetap sama, tetapi garis dan persentase karatnya tidak tampil.

## 6. Memanggil Damage-API

Ini cara termudah memakai deteksi dari project lain. Project Anda tidak perlu memasang YOLO atau menyimpan `.pt`.

Damage-API **tidak punya login**. Panggil dari server Anda, bukan dari browser, dan jangan membuka portnya ke internet.

### `POST /detect`

Kirim sebagai formulir (`multipart/form-data`), satu kali untuk setiap sisi:

| Isian | Wajib | Keterangan |
|---|---|---|
| `file` | Ya | Foto, paling besar 25 MB. Lewat web ini batasnya 15 MB |
| `side` | Tidak, tetapi sebaiknya diisi | `LEFT`, `RIGHT`, `TOP`, atau `REAR`. Bawaannya `LEFT` |
| `iso_code` | Tidak | Misalnya `22G1`. Tanpa ini tidak ada luas cm² dan kedalaman mm |
| `corners` | Tidak | Sudut kontainer dalam piksel: `[[x,y],[x,y],[x,y],[x,y]]`, urut kiri atas, kanan atas, kanan bawah, kiri bawah |
| `models` | Tidak | Nama model dipisah koma: `rust`, `dent`, `hole`, `scratch`. Kosong berarti semua yang siap |
| `include_image` | Tidak | `false` supaya foto bertanda tidak ikut dikirim. Bawaannya `true` |

Untuk sisi belakang, kirim `models=dent`. Damage-API tidak menolak karat di sisi `REAR`, tetapi hasilnya belum punya aturan.

Contoh Python. Isi `DAMAGE_API_URL` dengan alamat Damage-API Anda:

```python
import json
import os

import httpx

with open("sisi_kiri.jpg", "rb") as foto:
    jawaban = httpx.post(
        os.environ["DAMAGE_API_URL"] + "/detect",
        files={"file": foto},
        data={
            "side": "LEFT",
            "iso_code": "22G1",
            "models": "rust,dent",
            "include_image": "false",
            # Hapus baris ini kalau kontainer memenuhi seluruh foto
            "corners": json.dumps([[40, 20], [1400, 30], [1395, 530], [45, 525]]),
        },
        timeout=120,
    )
jawaban.raise_for_status()
hasil = jawaban.json()

for alasan in hasil["photo"]["retake"]:
    print("Foto ulang:", alasan)

BATAS_KARAT = 10  # persen
for panel in hasil["panels"]:
    persen = panel["damage"]["RUST"]["pct"]
    print(f"Panel L{panel['index']}: {persen}% karat", "-> ditagih" if persen > BATAS_KARAT else "")

for d in hasil["detections"]:
    if d["defect_type"] == "DENT":
        print(f"Penyok {d['area_cm2']} cm2, kira-kira {d['depth_mm']} mm, skor {d['confidence']}")
```

Bagian jawaban yang penting (dipersingkat dari jawaban asli):

```json
{
  "image_width": 1453,
  "image_height": 549,
  "damage_types_checked": ["DENT", "RUST"],
  "photo": { "retake": [], "corrected": ["The photo was washed out, so its contrast was restored before the check."] },
  "region": { "source": "full_photo", "corners": [[0, 0], [1453, 0], [1453, 549], [0, 549]] },
  "panels": [
    { "index": 1, "box": [0, 0, 0.5, 0.5], "area_cm2": 39240.7,
      "damage": { "RUST": { "pct": 3.92, "area_cm2": 1538.7, "threshold_pct": 10, "over_threshold": false } } }
  ],
  "detections": [
    { "defect_type": "DENT", "confidence": 0.273, "x1": 479, "y1": 136, "x2": 555, "y2": 191,
      "panel": 1, "area_cm2": 811.3, "relief": 0.155, "depth_mm": 40, "polygon": null },
    { "defect_type": "RUST", "confidence": 0.5584, "x1": 611, "y1": 61, "x2": 789, "y2": 198,
      "panel": 1, "area_cm2": 1456.9, "polygon": [[788, 84], [785, 84], [783, 80]] }
  ]
}
```

- `x1` sampai `y2` dan `polygon` dalam piksel foto asli.
- Goresan punya `line`, garis yang diukur dalam piksel foto asli, dan `length_cm`, panjangnya. Jenis lain berisi `null`.
- Untuk menagih karat, pakai `panels`. Bercak di `detections` hanya untuk digambar.
- Periksa `damage_types_checked`. Kalau `RUST` tidak ada di sana, karat **belum diperiksa**, bukan berarti kontainernya bersih.

### Alamat lain

| Alamat | Kegunaan |
|---|---|
| `GET /health` | Apakah layanan hidup dan model apa yang siap |
| `GET /models` | Status setiap model dan alasan kalau belum siap |
| `POST /billing` | Membandingkan hasil masuk dan keluar, lalu menghitung biaya. **Web ini tidak memakainya**, perhitungannya ada di `src/lib/` |
| `GET /docs` | Mencoba API dari browser |

### Kode kesalahan

| Kode | Arti |
|---|---|
| 400 | File bukan gambar yang valid |
| 413 | Foto lebih dari 25 MB |
| 422 | Sisi, kode ISO, sudut, atau nama model salah |
| 503 | Tidak ada model yang diminta yang siap |

## 7. Menyesuaikan ke project Anda

### A. Branch `ocr-rear-end`

Branch ini sudah berisi semua commit `ocr-rear-end` sampai `4d7fe4e`. Selama belum ada commit baru di sana, penggabungannya tidak akan konflik:

```bash
git fetch origin
git switch ocr-rear-end
git pull --ff-only
git merge origin/damage-detection
```

Setelah itu:

1. Tidak ada paket npm baru dan tidak ada migrasi database baru dari pekerjaan deteksi.
2. **Backend harus dibangun ulang.** `rates.py` sekarang mengenal `rustLimitPct`, dan backend lama menolak penyimpanan tarif yang memuatnya. `files.py` juga membetulkan ukuran foto HP yang tersimpan miring.
3. Container web harus bisa menjangkau Damage-API. Bawaannya `http://damage-api:4446`, dan bisa diganti lewat `DAMAGE_API_URL`. Kalau belum satu jaringan Docker:

```bash
sudo docker network connect scanner-network damage-api
```

Sambungan ini hilang kalau container `damage-api` dibuat ulang, jadi jalankan lagi setelah `docker compose up --build`.

Yang berubah dibanding `ocr-rear-end`:

- Formulir marker (`MarkerForm.tsx`) dihapus. Menambah dan membetulkan kerusakan dilakukan di Final check.
- Tombol Approve di Gate inspection diganti Final check.
- Menghapus kalibrasi kamera sebelumnya selalu dijawab 404, sekarang berjalan.
- `panelSection` sekarang 1 sampai 4, sebelumnya 1 sampai 6.

### B. Pemindai CCTV otomatis

`backend/app/gate_scanner.py` **masih memakai model kerusakan lama**. Jangan hanya mengganti `DAMAGE_API_URL` di backend ke port 4446, karena hasilnya akan salah tanpa pesan kesalahan:

| Keadaan sekarang | Akibatnya | Yang perlu diubah |
|---|---|---|
| Hanya mengirim `file` | Semua sisi dianggap `LEFT`, dan sisi belakang ikut diperiksa karatnya | Kirim `side`, `models`, `iso_code`, dan `corners` kalau ada |
| `MIN_CONFIDENCE = 0.5` | Hampir semua penyok dan banyak karat dibuang | Hapus ambang ini untuk Damage-API, karena ambangnya sudah diterapkan |
| Setiap hasil menjadi temuan sendiri | Setiap bercak karat ditagih terpisah | Buat satu temuan dari setiap panel yang melebihi batas |
| Mengirim gambar yang sudah diolah untuk cuaca | Warna karat berubah | Kirim gambar asli |

Aturan panelnya bisa dicontoh dari `rustOnSide` dan `sideSizeCm` di `src/lib/rust.ts`.

### C. Backend lain

Kalau backend diganti, web ini membutuhkan:

| Kebutuhan | Rincian |
|---|---|
| `GET /api/auth/me` | Menjawab 200 dengan `grants[].role_code`. Scan hanya untuk `OPERATOR` dan `SUPERVISOR` |
| Tarif | `rules.rustLimitPct`, angka 1 sampai 50. Kalau tidak ada, dipakai 10 |
| Kotak temuan | `x`, `y`, `w`, `h` dalam persen ukuran foto, 0 sampai 100 |
| Keyakinan karat per panel | Simpan tepat `1`. Dari angka itulah web mengenali temuan seluas panel |
| Ukuran foto | Lebar dan tinggi setelah foto ditegakkan menurut EXIF |

Supaya garis karat tampil di semua komputer, database perlu menyimpan isi `RustScan` (`src/types/cdd.ts`) untuk setiap foto, serta `depthRelief` untuk setiap penyok. Ini belum dibuat.

### D. Frontend lain

File berikut hanya berisi aturan, tanpa tampilan, jadi paling mudah dipindahkan: `src/lib/rust.ts`, `dent.ts`, `measure.ts`, `damage-review.ts`, `iso6346.ts`, dan tipenya di `src/types/cdd.ts`.

Urutan pemakaiannya:

```text
/detect -> toRustScan + toFindings -> finishScan -> withComparison -> reviewOf + priceDefect
           ubah format            ukur, panel   baru atau lama   ditagih, harga
```

`withComparison` ada di `src/lib/pairing.ts`.

### E. Panjang dan harga goresan

Goresan dihargai dari **panjang goresannya sendiri**, bukan dari luas atau sisi kotaknya:

1. `scratch.pt` menggambar bentuk goresan. `scratch.py` mengambil garis tengahnya, jadi goresan miring dan melengkung tetap benar. Potongan yang segaris dengan celah kecil dihitung sebagai satu goresan.
2. `/detect` mengembalikan garis itu sebagai `line`, dalam piksel foto, dan panjangnya sebagai `length_cm` kalau `iso_code` diisi.
3. Web menghitung panjang dari `line` dengan `lineLengthCm` di `src/lib/rust.ts`, memakai ukuran kontainer menurut kode ISO dan sudut yang ditandai. Kalau kode ISO dibetulkan sebelum disimpan, panjangnya ikut benar.
4. `assessMeasured` di `src/lib/measure.ts` mengambil keparahan dan harganya dari daftar di Repair rates.

| Panjang | Keparahan | Hanya cat | Sampai logam |
|---|---|---|---|
| Di bawah 10 cm | Light, keausan wajar | Rp0 | Rp0 |
| 10 sampai 30 cm | Minor | Rp0 | Rp50.000 |
| Di atas 30 sampai 100 cm | Moderate | Rp75.000 | Rp150.000 |
| Di atas 100 cm | Major | Rp1.500 per cm | Rp2.500 per cm |

Angka ini harga contoh. AI tidak tahu apakah goresannya sampai logam, jadi petugas yang mencentangnya di Final check. `POST /billing` di Damage-API memakai daftar yang sama untuk goresan cat (`billing: SCRATCH` di `config.yaml`).

### F. Menambah model jenis lain

1. Salin bobotnya ke `models/` di folder Damage-API.
2. Cocokkan `task`, `classes`, `imgsz`, `tile`, dan `conf` di `config.yaml` dengan cara model itu dilatih. Nama kelas harus sama dengan yang ada di dalam `.pt`.
3. Jalankan `docker compose restart`, lalu pastikan `/models` menulis `ready`.
4. Di web, tambahkan namanya ke `TRIALS` di `src/app/scan/page.tsx` dan ke jenis yang diterima `toFindings`, lalu ubah `detected` dan `trial` menjadi `true` di `src/lib/damage-class.ts`.

### G. Mengganti `.pt` dengan hasil latihan baru

1. Simpan file lama sebagai cadangan.
2. Pakai nama file yang sama, atau ubah `weights` di `config.yaml`.
3. Sesuaikan `conf`. Ambang terbaik berbeda untuk setiap hasil latihan.
4. Jalankan `docker compose restart`.
5. Bandingkan beberapa foto TANTO yang sama sebelum dan sesudahnya. `check_model.py` membandingkan dengan model lama, jadi wajar kalau gagal. Perbarui `tests/reference/expected.json` setelah model barunya diterima.

## 8. Menjalankan Damage-API

Di folder `Damage-API`, setelah semua `.pt` ada di `models/`:

```bash
docker compose up -d --build
```

```bash
curl -s http://127.0.0.1:4446/models
```

`rust`, `dent`, `hole`, dan `scratch` harus `ready`.

Pemeriksaan bahwa hasilnya sama dengan pelatihan. Keduanya harus berakhir dengan `PASS`. Foto ujinya (`1.png` sampai `4.png`) tidak ada di repository ini, jadi salin dulu dari `kontainer-api/Damage-API/tests/reference/` di server. Tanpa foto itu, `check_dent.py` tetap menulis `PASS` padahal tidak memeriksa apa pun:

```bash
docker compose run --rm -v ./tests:/app/tests damage-api python tests/check_model.py
```

```bash
docker compose run --rm -v ./tests:/app/tests damage-api python tests/check_dent.py
```

Perubahan `config.yaml` atau isi `models/` cukup dengan `docker compose restart`. Perubahan kode `.py` perlu `--build`.

## 9. Yang belum pasti

| Hal | Keadaan |
|---|---|
| Batas karat 10% dan major mulai 20% | Angka sementara, perlu diputuskan bersama depo |
| Kedalaman penyok, dan batas 35 mm | Perkiraan, belum dikalibrasi dengan hasil ukur |
| Harga per cm² | Harga contoh, belum tarif resmi |
| Karat di sisi belakang | Menunggu metode |
| Lubang | Uji coba: di foto uji, 3 dari 4 lubang asli TANTO ditemukan. Perlu foto lubang lebih banyak. Pintu belum dicari karena masih sering salah |
| Goresan | Uji coba: di foto uji, 5 dari 20 goresan asli TANTO ditemukan, dan panjangnya meleset rata-rata 17%. Banyak yang terlewat, jadi orang tetap harus mencarinya. Perlu foto goresan lebih banyak |
| Harga goresan | Harga contoh, belum tarif resmi |
| Pemindai CCTV otomatis | Masih memakai model lama, lihat 7B |
| Garis karat dan kedalaman di komputer lain | Belum ada tempatnya di database |
| Uji setelah penggabungan | Alur web diuji dengan Damage-API asli, tetapi login, database, dan OCR memakai tiruan. Penyimpanan ke database asli dan CCTV asli belum diuji |

## 10. Kalau ada masalah

| Gejala | Penyebab yang mungkin |
|---|---|
| `Damage-API tidak dapat dihubungi` | Damage-API mati, atau belum satu jaringan Docker dengan web |
| `The damage service is not the rust and dent Damage-API` | `DAMAGE_API_URL` mengarah ke layanan lama di port 4445 |
| `Rust model is not ready on the server` | `rust.pt` belum ada atau gagal dimuat, lihat `/models` |
| `Damage-API on the server is out of date` | Damage-API belum versi panel 2 × 2, bangun ulang |
| Persentase karat terlalu kecil | Sudut kontainer tidak ditandai, jadi latar belakang ikut dihitung |
| Persentase berbeda dari uji sendiri | Foto tidak diperkecil ke 566 px atau tidak dipotong 640 px |
| Penyok muncul di luar kontainer | Dinding tidak ditemukan. Tandai sudutnya |
| Batas karat tidak bisa disimpan | Backend belum dibangun ulang, atau akunnya bukan admin |
