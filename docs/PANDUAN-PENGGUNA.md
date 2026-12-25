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
| **Survey reports** | Laporan lengkap. Data dan foto saat masuk dan keluar ditampilkan bersama. Yang belum di-scan ditulis **Not scanned yet**. Klik **Print or save PDF** untuk mencetak |
| **Repair rates** | Harga yang dipakai untuk perkiraan biaya |
| **CCTV** | Menonton gate, mengambil gambar untuk diperiksa, dan memutar ulang rekaman |
| **Messages** | Pesan antara petugas dan supervisor |
| Ikon lonceng | Scan yang punya kerusakan dan belum direview |

Agar **Entry vs exit** bisa membandingkan, scan kontainer yang sama dua kali: sekali dengan stage **At entry**, sekali dengan **At exit**. Urutannya bebas: scan yang lebih lama menjadi **Before**, yang lebih baru menjadi **After**.

Pasangannya dicari dari nomor kontainer yang sama persis. Kalau muncul peringatan nomor mirip atau tipe berbeda, periksa fotonya dulu, karena bisa jadi salah satunya salah baca atau kontainernya berbeda.

### CCTV

- **Live** menampilkan keempat kamera. Kamera yang mati ditandai, dan menyambung sendiri setelah hidup lagi.
- **Take pictures** mengambil gambar semua kamera sekaligus, lalu membuka halaman **Upload photos**. Setiap sisi langsung diperiksa. Pilih **Stage**, cocokkan hasilnya, lalu simpan seperti biasa.
- **Replay** memutar ulang rekaman. Pilih waktunya di **Go to**, atau klik bagian berwarna pada garis waktu. **Take pictures** juga bisa dipakai di sini kalau kontainernya sudah lewat.
- Tombol **Replay** di sebuah scan CCTV membuka rekaman beberapa detik sebelum gambarnya diambil.

Rekaman lama dihapus sendiri. Scan yang sudah disimpan dan fotonya tidak ikut terhapus.

### Data memperbarui sendiri

Halaman tidak perlu di-refresh. Scan, keputusan, dan pesan baru muncul dalam beberapa detik, dengan pemberitahuan di kanan bawah. Klik pemberitahuannya untuk membukanya. Angka di judul tab menunjukkan jumlah yang belum dilihat.

- **Reconnecting** berarti server tidak terjangkau. Halaman mencoba lagi sendiri.
- **Signed out** berarti masa login habis. Klik **Sign in again**.

### Kirim pesan

1. Buka **Messages**, lalu pilih orangnya. Dari **Gate inspection**, tombol **Message about this scan** langsung menyertakan scan yang sedang dibuka.
2. Tulis pesannya, lalu tekan **Enter**. Untuk baris baru, tekan **Shift + Enter**.

Petugas bisa berkirim pesan dengan supervisor, dan sesama supervisor. Sesama petugas tidak bisa. Pesan yang sudah terkirim tidak bisa diubah atau dihapus.

## 4. Periksa dan setujui

Semua perubahan berikut **langsung tersimpan** ke database, tanpa tombol simpan tambahan:

| Yang diubah | Di mana |
|---|---|
| Nomor, tipe, dan plat | **Gate inspection**, tombol **Correct** |
| Kotak kerusakan: tambah, ubah, hapus | **Gate inspection**, centang **Edit markers** |
| Kerusakan baru atau lama, ukuran, tingkat, wajar atau tidak, ditagih atau tidak | **Entry vs exit** |
| Approve dan Flag | **Gate inspection** atau **Survey reports** |

- Tulisan **Saving changes** berarti perubahan masih dikirim. Tunggu sampai kembali menjadi **Database connected** sebelum menutup halaman.
- Tulisan **Not saved** berarti perubahan gagal disimpan. Layar kembali menampilkan isi database, jadi ulangi perubahannya.
- Kalau jenis, ukuran, atau tingkat kerusakan diubah, keputusan sebelumnya batal dan perlu diputuskan lagi.
- **Flag** menandai scan yang bermasalah. Scan masih bisa dibetulkan, lalu disetujui.
- **Approve** mengunci scan sebagai bukti. **Setelah itu scan tidak bisa diubah lagi**, termasuk oleh admin. Kerusakan yang belum diputuskan memakai saran aplikasi, dan jumlahnya disebutkan sebelum Anda menyetujui.

Nama petugas dan waktunya tercatat di setiap perubahan.

**Yang belum tersimpan:** perubahan harga di **Repair rates**. Harganya kembali ke contoh saat halaman di-refresh.

## 5. Cara membaca hasil

- **Kerusakan** adalah temuan AI, jadi tetap perlu diperiksa orang. Temuan dengan keyakinan di bawah 50% tidak ditampilkan.
- **Tiang pintu** hanya info tambahan. Model masih sering menilai tiang bengkok sebagai lurus, jadi selalu periksa langsung.
- **Luas dan panjang** diperkirakan dari ukuran kotak di foto, bukan hasil pengukuran.
- **Biaya** memakai harga contoh, bukan tarif depo yang resmi.
- **Label "New"** adalah saran: di foto Before tidak ada kerusakan sejenis di tempat yang kira-kira sama. Sudut foto yang berbeda bisa membuatnya keliru, jadi betulkan di kolom **Since** kalau perlu. **Not compared** berarti belum ada scan pembanding.
- **Tingkat keparahan** penyok dan karat dihitung dari perkiraan luas. Jenis lain selalu mulai dari Minor. Scan lama tetap memakai tingkat yang dulu.
- **Not checked** pada segel dan plakat bahan berbahaya berarti belum ada data pemeriksaannya.

## 6. Kalau ada masalah

| Yang muncul | Yang dilakukan |
|---|---|
| Halaman tidak bisa dibuka | Pastikan perangkat terhubung ke jaringan atau VPN yang sama dengan server |
| "That username and password do not match" | Periksa username dan password, atau minta bantuan admin |
| "OCR gagal" | Isi nomor, tipe, dan plat secara manual, atau ulangi dengan foto yang lebih jelas |
| "Deteksi kerusakan gagal" | Kalau ada tombol **Re-analyse photo**, klik lalu pilih fotonya lagi. Kalau tidak ada, klik **Analyse photo** sekali lagi |
| "Data scan ditolak" | Periksa nomor kontainer: 4 huruf, 7 angka, dan check digit harus cocok |
| "Scan gagal disimpan" | Jangan refresh. Klik **Finish inspection & submit** lagi. Kalau tetap gagal, hubungi admin |
| "Scans could not be loaded from the database" | Refresh halaman. Kalau tetap muncul, hubungi admin |
