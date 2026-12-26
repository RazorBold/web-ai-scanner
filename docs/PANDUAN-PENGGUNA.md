# Panduan Pengguna Web AI Scanner

Web AI Scanner membantu petugas memeriksa kontainer dari foto. Aplikasi membaca nomor kontainer, tipe, dan plat, lalu menandai kerusakan yang terlihat. Hasilnya disimpan dan bisa dicetak sebagai laporan.

## Alur singkat

```mermaid
flowchart TD
    A[Login] --> B[Buka Upload photos]
    B --> C[Pilih foto sisi REAR]
    C --> D[Klik Analyse photo]
    D --> E{Nomor, tipe, dan plat benar?}
    E -- Belum --> F[Perbaiki di kolom kanan]
    F --> G[Klik Save side]
    E -- Sudah --> G
    G --> H{Keempat sisi selesai?}
    H -- Belum --> I[Pilih foto sisi berikutnya, lalu Analyse photo]
    I --> G
    H -- Sudah --> J[Klik Finish inspection & submit]
    J --> K[Scan tersimpan]
    K --> L[Lihat di History]
    L --> M[Cetak dari Survey reports]
```

## 1. Login

1. Buka alamat aplikasi di browser. Tanyakan alamat dan akunnya ke admin.
2. Isi username dan password, lalu klik **Sign in**.

| Pilihan | Lama login |
|---|---|
| **Keep me signed in** dicentang | Paling lama 30 hari, atau berakhir setelah 7 hari tidak dipakai |
| Tidak dicentang | Paling lama 12 jam, atau berakhir setelah 2 jam tidak dipakai |

Di komputer yang dipakai bersama, jangan centang pilihan itu, dan klik nama Anda di kanan atas, lalu **Sign out** setelah selesai.

Tombol matahari/bulan di kanan atas mengganti mode terang dan gelap. Pilihannya diingat di browser itu. Laporan yang dicetak selalu berlatar putih.

## 2. Scan kontainer

Siapkan empat foto: belakang (**REAR**), kiri (**LEFT**), kanan (**RIGHT**), dan atap (**TOP**). Formatnya JPG, PNG, atau WEBP, maksimal 15 MB per foto.

1. Buka **Upload photos**.
2. Mulai dari sisi **REAR**, karena nomor kontainer, tipe, dan plat dibaca dari foto ini.
3. Klik **Choose a photo**, pilih fotonya, lalu klik **Analyse photo**.
4. Periksa kolom di sebelah kanan. Perbaiki kalau ada yang salah baca.
   Tiang pintu juga ditandai di foto: hijau untuk lurus, merah untuk bengkok, kuning untuk cek manual.
   Di bawah foto, kondisi tiap tiang tertulis dari kiri ke kanan. Kalau AI salah, betulkan di situ **sebelum disimpan**, karena setelah itu tidak bisa diubah.
5. Pilih **Stage** (masuk, keluar, atau di yard) dan **Taken with** (sumber foto).
6. Klik **Save REAR side**. Aplikasi pindah ke sisi berikutnya.
7. Ulangi untuk LEFT, RIGHT, dan TOP.
8. Setelah keempatnya selesai, klik **Finish inspection & submit**.

Kalau berhasil, Anda pindah ke halaman **Gate inspection** dan scan tadi langsung tampil.

> **Jangan refresh atau menutup halaman sebelum langkah 8.** Foto dan hasil analisis baru masuk database setelah tombol terakhir diklik.

Nomor kontainer harus 4 huruf dan 7 angka. Tulisan **Check digit matches** berarti angka terakhirnya cocok dengan rumus standar ISO 6346. Kalau tidak cocok, scan tidak bisa disimpan. Bandingkan lagi dengan foto, lalu betulkan.

## 3. Lihat hasil

| Menu | Kegunaan |
|---|---|
| **Gate inspection** | Detail satu scan: foto, kotak kerusakan, luas, dan perkiraan biaya |
| **History** | Mencari scan menurut nomor, plat, gate, risiko, atau status. Menampilkan 200 scan terbaru |
| **Entry vs exit** | Membandingkan foto saat masuk dan saat keluar |
| **Survey reports** | Laporan lengkap. Data, daftar kerusakan, foto, dan tanda tangan saat masuk dan keluar ditampilkan bersama sebagai bukti. Yang belum di-scan ditulis **Not scanned yet**. Klik **Print or save PDF** untuk mencetak |
| **Repair rates** | Harga yang dipakai untuk perkiraan biaya |
| **Approvals** | Scan yang menunggu disetujui supervisor, dan yang di-flag |
| **CCTV** | Menonton gate, mengambil gambar untuk diperiksa, dan memutar ulang rekaman |
| **Messages** | Pesan antara petugas dan supervisor |
| Ikon lonceng | Untuk semua akun: scan yang punya kerusakan atau tiang bengkok dan belum direview, termasuk yang bertambah rusak. Scan tanpa temuan tidak muncul di sini; semua yang menunggu ada di **Approvals**. Petugas juga diberi tahu saat scan miliknya di-approve atau di-flag. Tanda sudah dibaca mengikuti akun, jadi sama di semua perangkat |

Agar **Entry vs exit** bisa membandingkan, scan kontainer yang sama dua kali: sekali dengan stage **At entry**, sekali dengan **At exit**. Urutannya bebas: scan yang lebih lama menjadi **Before**, yang lebih baru menjadi **After**.

Untuk mencari kerusakan yang terjadi di luar depo, scan **At exit** dulu saat kontainer berangkat, lalu **At entry** saat pulang. Setelah nomor kontainernya terisi, tulisan di bawah pilihan **Stage** memberi tahu scan mana yang akan jadi pembandingnya, atau mengingatkan kalau belum ada.

Pastikan kode ISO benar, misalnya `22G1` untuk 20 kaki dan `45G1` untuk 40 kaki. Kode ini dipakai untuk menghitung luas kerusakan.

Setelah scan kedua disimpan, aplikasi langsung menulis kesimpulannya di **Gate inspection**, **Entry vs exit**, dan laporan:

| Tulisan | Artinya |
|---|---|
| **More damage than at exit** | Ada kerusakan baru, atau ada tiang pintu yang baru bengkok |
| **Same as at exit, no new damage** | Tidak ada yang bertambah |
| **No new damage found, but part of it needs your check** | Ada bagian yang tidak bisa dibandingkan, misalnya sisinya tidak difoto atau tiangnya tidak terlihat jelas |

Kalau scan pertamanya saat masuk, tulisannya menjadi **at entry**. Kesimpulan ini berasal dari hasil AI, jadi tetap cocokkan dengan fotonya.

Pasangannya dicari dari nomor kontainer yang sama persis. Kalau muncul peringatan nomor mirip atau tipe berbeda, periksa fotonya dulu, karena bisa jadi salah satunya salah baca atau kontainernya berbeda.

### CCTV

**Pemindai otomatis.** Ini cara kerja utamanya. **Upload photos** dan **Take pictures** hanya untuk mencoba AI, atau kalau pemindainya mati.

1. Kontainer lewat di jalur keluar. Kamera mengambil gambarnya, lalu AI memeriksa dan menyimpannya sendiri sebagai **At exit**.
2. Saat kontainer yang sama kembali lewat jalur masuk, sistem menyimpannya sebagai **At entry** dan langsung membandingkannya dengan data waktu keluar.
3. Hasilnya bisa dibuka di **Entry vs exit** dan **Survey reports**. Scan-nya menunggu di **Approvals**.

- Tulisan di bagian atas halaman CCTV menunjukkan pemindainya sedang menyala atau mati.
- Scan muncul sekitar satu sampai dua menit setelah truk lewat, karena AI membaca beberapa gambar.
- **Number not read** berarti nomornya tidak terbaca dengan yakin. Buka scan-nya, klik **Correct**, lalu isi nomornya dari foto belakang. Scan tanpa nomor tidak bisa di-approve atau dibandingkan.
- Semua petugas boleh membetulkan scan otomatis, bukan hanya satu orang.

- **Live** menampilkan keempat kamera, beserta resolusi dan frame rate yang benar-benar diterima. Kamera yang mati menyambung sendiri setelah hidup lagi.
- **Unstable** berarti videonya sempat putus dalam 10 menit terakhir.
- **View this angle in the inspection** membuka sisi yang sama di **Gate inspection**, pada scan yang terakhir dibuka.
- Kamera yang mati lebih dari 30 detik muncul di ikon lonceng, dan tetap di sana sampai hidup lagi. Kamera yang belum pernah dipasang tidak dianggap mati.
- **Take pictures** mengambil gambar semua kamera sekaligus, lalu membuka halaman **Upload photos**. Setiap sisi langsung diperiksa. Pilih **Stage**, cocokkan hasilnya, lalu simpan seperti biasa.
- **Replay** memutar ulang rekaman. Pilih waktunya di **Go to**, atau klik bagian berwarna pada garis waktu. **Take pictures** juga bisa dipakai di sini kalau kontainernya sudah lewat.
- Tombol **Replay** di sebuah scan CCTV membuka rekaman beberapa detik sebelum gambarnya diambil.

Rekaman lama dihapus sendiri. Scan yang sudah disimpan dan fotonya tidak ikut terhapus.

### Data memperbarui sendiri

Halaman tidak perlu di-refresh. Scan, keputusan, dan pesan baru muncul dalam beberapa detik, dengan pemberitahuan di kanan bawah. Klik pemberitahuannya untuk membukanya. Angka di judul tab menunjukkan jumlah yang belum dilihat.

- **Reconnecting** berarti server tidak terjangkau. Halaman mencoba lagi sendiri.
- **Signed out** berarti masa login habis. Klik **Sign in again**.

### Kirim pesan

```mermaid
flowchart LR
    A[Buka Messages] --> B[Cari nama orangnya]
    B --> C[Tulis pesan]
    B --> D[Klik penjepit kertas,<br/>pilih gambar atau dokumen]
    D --> E[Periksa pratinjau,<br/>tambah keterangan]
    C --> F[Kirim]
    E --> F
    F --> G[Satu centang: terkirim]
    G --> H[Dua centang biru: dibaca]
```

1. Buka **Messages**. Ketik nama di **Search by name**, lalu pilih orangnya. Dari **Gate inspection**, tombol **Message about this scan** langsung menyertakan scan yang sedang dibuka.
2. Tulis pesannya, lalu tekan **Enter**. Untuk baris baru, tekan **Shift + Enter**.
3. Untuk mengirim file, klik ikon penjepit kertas, lalu pilih **Photo** atau **Document**. File juga bisa diseret ke percakapan, dan gambar bisa ditempel dengan **Ctrl + V**. Maksimal 10 file sekali kirim.
4. Untuk membalas satu pesan, klik tanda panah di sampingnya atau klik pesannya dua kali. Klik **X** untuk batal. Klik kutipan di pesan balasan untuk melihat pesan aslinya.
5. Untuk menghapus pesan Anda sendiri, klik ikon tempat sampah di sampingnya. Pesannya hilang untuk Anda dan lawan bicara, dan diganti tulisan **Message deleted**. Ini tidak bisa dibatalkan.
6. Klik gambar di percakapan untuk memperbesarnya. Klik dokumen untuk mengunduhnya.

| Yang bisa dikirim | Jenis |
|---|---|
| Gambar | JPG, PNG, WEBP |
| Dokumen | PDF, DOCX, XLSX, PPTX, TXT, CSV |

Ukurannya maksimal 15 MB per file. Dokumen yang berisi macro ditolak. Hanya Anda dan lawan bicara yang bisa membuka filenya. File tidak dipindai antivirus, jadi jangan buka dokumen yang tidak Anda kenali.

Petugas bisa berkirim pesan dengan supervisor, dan sesama supervisor. Sesama petugas tidak bisa. Yang muncul di daftar hanya orang yang boleh Anda kirimi pesan. Pesan yang sudah terkirim tidak bisa diubah, dan pesan orang lain tidak bisa dihapus. Pesan yang dihapus masih tersimpan di database sebagai bukti.

Percakapan dengan pesan terbaru selalu paling atas. Yang belum dibaca ditulis tebal.

## 4. Periksa dan setujui

```mermaid
flowchart LR
    A[Petugas menyimpan scan] --> B[Petugas membetulkan<br/>data yang salah]
    B --> C[Supervisor memutuskan<br/>wajar atau ditagih]
    C --> D{Sudah benar?}
    D -- Belum --> E[Flag]
    E --> B
    D -- Sudah --> F[Approve, scan terkunci]
```

Semua scan yang belum disetujui ada di menu **Approvals**, yang paling lama di atas:

| | Supervisor | Petugas |
|---|---|---|
| Isinya | Semua scan di deponya | Hanya scan miliknya |
| Angka di menu | Scan yang menunggu disetujui | Scan yang di-flag dan perlu dibetulkan |

1. Buka **Approvals**, lalu klik **Review** di scan yang mau diperiksa.
2. Cocokkan foto, nomor, dan kerusakannya.
3. Klik **Approve** atau **Flag** di kotak **Damage and repair**.

Angkanya berkurang setelah scan diputuskan, bukan setelah dibuka. Admin yang bukan supervisor tidak punya menu ini.

Semua akun memakai halaman yang sama. Yang berbeda adalah haknya:

| | Petugas (operator) | Supervisor | Admin |
|---|---|---|---|
| Melihat scan dan laporan | Semua scan di deponya | Semua scan di deponya | Semua scan di deponya |
| Membuat scan | Ya | Ya | Tidak |
| Mengoreksi scan | Hanya yang dibuatnya sendiri | Semua scan di deponya | Tidak |
| Memutuskan tidak ditagih | Hanya scan yang dibuatnya sendiri | Semua scan di deponya | Tidak |
| Memutuskan wajar atau ditagih | Tidak | Ya | Tidak |
| Approve dan Flag | Tidak | Ya | Tidak |
| Mengubah harga | Tidak, hanya melihat | Tidak, hanya melihat | Ya |
| Berkirim pesan | Ke supervisor | Ke petugas dan supervisor lain | Tidak |

Satu akun bisa punya lebih dari satu peran, misalnya admin sekaligus supervisor. Haknya digabung.

Semua perubahan berikut **langsung tersimpan** ke database, tanpa tombol simpan tambahan:

| Yang diubah | Di mana |
|---|---|
| Nomor, tipe, dan plat | **Gate inspection**, tombol **Correct** |
| Kotak kerusakan: tambah, ubah, hapus | **Gate inspection**, centang **Edit markers** |
| Kerusakan baru atau lama, ukuran, tingkat, wajar atau tidak, ditagih atau tidak | **Entry vs exit** |
| Approve dan Flag (supervisor) | **Gate inspection** atau **Survey reports** |

- Tulisan **Saving changes** berarti perubahan masih dikirim. Tunggu sampai kembali menjadi **Database connected** sebelum menutup halaman.
- Tulisan **Not saved** berarti perubahan gagal disimpan. Layar kembali menampilkan isi database, jadi ulangi perubahannya.
- Kalau jenis, ukuran, atau tingkat kerusakan diubah, keputusan sebelumnya batal dan perlu diputuskan lagi.
- Di **Entry vs exit**, petugas hanya bisa memilih **Supervisor decides** atau **No charge**. Kalau supervisor sudah memilih **Charge**, petugas tidak bisa menggantinya.
- **Flag** menandai scan yang bermasalah. Scan masih bisa dibetulkan, lalu disetujui.
- **Approve** mengunci scan sebagai bukti. **Setelah itu scan tidak bisa diubah lagi**, termasuk oleh admin. Kerusakan yang belum diputuskan memakai saran aplikasi, dan jumlahnya disebutkan sebelum Anda menyetujui.

Nama petugas dan waktunya tercatat di setiap perubahan.

### Mengubah harga

Hanya admin yang bisa mengubah harga.

1. Buka **Repair rates**, lalu ubah harganya. Lihat contoh hasilnya di **Try a calculation**.
2. Centang **These are the depot's official prices** kalau itu memang tarif resmi. Selama belum dicentang, laporan menulis bahwa harganya contoh.
3. Klik **Save rates**.

Harga baru berlaku untuk scan berikutnya. **Scan lama tetap memakai harga saat scan itu disimpan.**

## 5. Cara membaca hasil

- **Kerusakan** adalah temuan AI, jadi tetap perlu diperiksa orang. Temuan dengan keyakinan di bawah 50% tidak ditampilkan.
- **Tiang pintu** hanya info tambahan. Model masih sering menilai tiang bengkok sebagai lurus, jadi selalu periksa langsung.
- **Luas dan panjang** diperkirakan dari ukuran kotak di foto. Kalau sudah diukur langsung, isi luasnya dalam cm² di **Entry vs exit**, kolom **Size**. Keparahan dan harganya ikut dihitung ulang. Kosongkan untuk kembali ke perkiraan.
- **Biaya** adalah luas × harga per cm² × faktor keparahan. Rumusnya ditulis di bawah setiap harga. Selama tertulis **example prices**, jangan dipakai untuk menagih.
- **Label "New"** adalah saran: di foto Before tidak ada kerusakan sejenis di tempat yang kira-kira sama. Sudut foto yang berbeda bisa membuatnya keliru, jadi betulkan di kolom **Since** kalau perlu. **Not compared** berarti belum ada scan pembanding.
- **Tingkat keparahan** penyok dan karat dihitung dari perkiraan luas. Jenis lain selalu mulai dari Minor. Scan lama tetap memakai tingkat yang dulu.
- **Not checked** pada segel dan plakat bahan berbahaya berarti belum ada data pemeriksaannya.

## 6. Kalau ada masalah

| Yang muncul | Yang dilakukan |
|---|---|
| Halaman tidak bisa dibuka | Pastikan perangkat terhubung ke jaringan atau VPN yang sama dengan server |
| "That username and password do not match" | Periksa username dan password, atau minta bantuan admin |
| "Too many failed attempts for this account" | Tunggu lima menit, lalu coba lagi. Kalau lupa password, minta bantuan admin |
| "This file type is not accepted, or the file is damaged" | Simpan ulang sebagai PDF atau JPG, lalu kirim lagi |
| "You are sending too fast" | Tunggu satu menit, lalu kirim lagi |
| "OCR gagal" | Isi nomor, tipe, dan plat secara manual, atau ulangi dengan foto yang lebih jelas |
| "Deteksi kerusakan gagal" | Kalau ada tombol **Re-analyse photo**, klik lalu pilih fotonya lagi. Kalau tidak ada, klik **Analyse photo** sekali lagi |
| "Data scan ditolak" | Periksa nomor kontainer: 4 huruf, 7 angka, dan check digit harus cocok |
| "Scan gagal disimpan" | Jangan refresh. Klik **Finish inspection & submit** lagi. Kalau tetap gagal, hubungi admin |
| "Your account is not allowed to change this scan" | Scan itu dibuat orang lain, atau perubahannya hanya boleh dilakukan supervisor. Kirim pesan ke supervisor |
| "Scans could not be loaded from the database" | Refresh halaman. Kalau tetap muncul, hubungi admin |
