# Panduan Pengguna Web AI Scanner

Web AI Scanner memeriksa kontainer yang lewat di gate. Aplikasi membaca nomor, tipe, dan plat, menandai kerusakan yang terlihat, lalu membandingkan kondisi saat kontainer keluar dan saat kembali. Hasilnya bisa dicetak sebagai laporan.

## Alur utama

```mermaid
flowchart TD
    A[Kontainer keluar lewat gate] --> B[CCTV memotret, AI memeriksa]
    B --> C[Tersimpan sebagai At exit]
    C --> D[Kontainer kembali]
    D --> E[CCTV memotret, AI memeriksa]
    E --> F[Tersimpan sebagai At entry]
    F --> G[Dibandingkan dengan data saat keluar]
    G --> H[Petugas membetulkan yang salah]
    H --> I[Supervisor memutuskan dan menyetujui]
    I --> J[Laporan dicetak]
```

Langkah sampai perbandingan berjalan sendiri. Orang hanya memeriksa dan memutuskan.

> Kamera gate direncanakan hidup Januari 2027. Sampai saat itu, scan dibuat dengan mengunggah foto, seperti di bagian 2.

## 1. Login

1. Buka alamat aplikasi di browser. Tanyakan alamat dan akunnya ke admin.
2. Isi username dan password, lalu klik **Sign in**.

Lupa password? Minta admin menggantinya. Password belum bisa diganti sendiri.

| Pilihan | Lama login |
|---|---|
| **Keep me signed in** dicentang | Paling lama 30 hari, atau berakhir setelah 7 hari tidak dipakai |
| Tidak dicentang | Paling lama 12 jam, atau berakhir setelah 2 jam tidak dipakai |

Di komputer yang dipakai bersama, jangan centang pilihan itu, dan klik nama Anda di kanan atas, lalu **Sign out** setelah selesai.

Tombol matahari/bulan di kanan atas mengganti mode terang dan gelap. Pilihannya diingat di browser itu. Di layar laptop, menu kiri hanya menampilkan ikon; klik panah di bawahnya untuk memunculkan namanya. Laporan yang dicetak selalu berlatar putih.

### Halaman pertama setelah login

Halaman **Dashboard** berbeda untuk setiap peran:

| Peran | Isi dashboard | Tombol utama |
|---|---|---|
| Petugas (operator) | Scan yang harus dibetulkan: yang di-flag, dan yang nomornya belum benar. Lalu scan yang menunggu supervisor | **Correct**, **Upload photos** |
| Supervisor | Scan yang menunggu keputusan, kontainer yang kembali dengan kerusakan baru, dan jumlah yang disetujui hari ini | **Review**, **Compare** |
| Admin | Harga yang dipakai, riwayat perubahan harga, dan hal yang perlu diperhatikan di sistem | **Change prices** |

Akun yang admin sekaligus supervisor punya dua tab di atas dashboard untuk berpindah. Semua perannya tertulis di kanan atas, di bawah nama.

Menu **Approvals** hanya ada untuk supervisor dan admin. Admin yang bukan supervisor tidak melihat menu **CCTV**, **Upload photos**, dan **Messages**, karena tidak punya hak di sana.

## 2. Scan dengan foto atau video

Cara ini untuk mencoba AI, atau kalau pemindai otomatisnya mati.

Siapkan empat foto: belakang (**Rear end**), kiri (**Left side**), kanan (**Right side**), dan atap (**Roof**). Formatnya JPG, PNG, atau WEBP, maksimal 15 MB per foto.

1. Buka **Upload photos**.
2. Mulai dari **Rear end**, karena nomor kontainer, tipe, dan plat dibaca dari foto ini.
3. Klik **Choose a photo or video**, pilih fotonya, lalu klik **Analyse photo**.
   Garis putih menunjukkan kontainer yang ditemukan AI. Kalau garisnya meleset atau tidak ada, klik **Correct container corners** atau **Mark container corners**, geser keempat titik ke sudut kontainer, lalu klik **Analyse photo** lagi. Ukuran dan pencocokan kerusakan jadi lebih tepat.
4. Periksa kolom di sebelah kanan. Perbaiki kalau ada yang salah baca.
   Tiang pintu juga ditandai di foto: hijau untuk lurus, merah untuk bengkok, kuning untuk cek manual.
   Di bawah foto, kondisi tiap tiang tertulis dari kiri ke kanan. Kalau AI salah, betulkan di situ **sebelum disimpan**, karena setelah itu tidak bisa diubah.
5. Periksa **Stage** (masuk, keluar, atau di yard) dan **Taken with** (sumber foto).
6. Klik **Save rear end**. Aplikasi pindah ke sisi berikutnya.
7. Ulangi untuk tiga sisi lainnya.
8. Setelah keempatnya selesai, klik **Finish inspection**.

Kalau berhasil, Anda pindah ke halaman **Gate inspection** dan scan tadi langsung tampil.

> **Jangan refresh atau menutup halaman sebelum langkah 8.** Foto dan hasil analisis baru masuk database setelah tombol terakhir diklik.

Nomor kontainer harus 4 huruf dan 7 angka. Tulisan **Check digit matches** berarti angka terakhirnya cocok dengan rumus standar ISO 6346. Kalau tidak cocok, scan tidak bisa disimpan. Bandingkan lagi dengan foto, lalu betulkan.

### Mencoba dengan video

Kotak **Choose a photo or video** juga menerima video MP4, WEBM, atau MOV. Yang diperiksa AI adalah satu gambar dari video itu untuk setiap sisi.

1. Pilih videonya, lalu putar dan jeda saat sisi yang diminta terlihat jelas.
2. Kalau gambarnya buram, klik **Find a sharper one nearby**. Tombol panah menggeser video 0,1 detik.
3. Klik **Analyse this picture**. Selanjutnya sama seperti foto.

Setelah satu sisi disimpan, videonya tetap terbuka, jadi sisi berikutnya bisa diambil dari video yang sama. Kalau setiap sisi punya video sendiri, pilih video berikutnya. Untuk mengganti gambar, klik **Choose another picture from the video**.

Videonya tidak dikirim ke server dan tidak disimpan; hanya gambar yang Anda pilih.

## 3. Lihat hasil

Halaman **Gate inspection** kosong sampai Anda menyelesaikan scan di **Upload photos**, atau memilih scan lama di daftar atas. Scan itu tetap terbuka sampai Anda memilih yang lain, keluar dari akun, atau menutup tab-nya. Untuk mengosongkannya, pilih **Close this scan** di daftar atas; datanya tidak terhapus.

Setelah ada scan, halamannya dibagi tiga:

- **Kiri**: nomor, check digit, tipe, plat, segel, dan tiang pintu. Tulisan **Not stored** di **OCR confidence** berarti angka itu tidak disimpan database.
- **Tengah**: foto yang dipilih. Ganti sisi di baris atas, dan ganti tampilan (**Damage**, **Photo**, **Heat map**, **Repair cost**, **All four**) di baris bawahnya. Tombol panah di kanan atas foto membukanya sepenuh layar; tekan **Esc** untuk kembali.
- **Kanan**: keempat foto dengan jumlah kerusakan dan biayanya, lalu data laporan. **Manager** adalah supervisor yang menyetujui atau mem-flag.

Kerusakan ditandai dengan **kotak**, karena model AI yang sekarang hanya mengirim kotak. Tanda berbentuk garis tepi (polygon) baru bisa dipakai setelah modelnya diganti dengan model segmentasi. Sampai saat itu, pilihannya bertuliskan **Polygon, not available yet**.

| Menu | Kegunaan |
|---|---|
| **Dashboard** | Pekerjaan yang menunggu, sesuai peran akun |
| **Gate inspection** | Detail satu scan: foto, kotak kerusakan, luas, dan perkiraan biaya |
| **History** | Mencari scan menurut nomor, plat, gate, risiko, atau status. Memuat 200 scan terbaru, 20 per halaman |
| **Entry vs exit** | Membandingkan foto saat keluar dan saat kembali |
| **Survey reports** | Laporan lengkap. Data, daftar kerusakan, foto, dan tanda tangan saat masuk dan keluar ditampilkan bersama sebagai bukti. Yang belum di-scan ditulis **Not scanned yet**. Fotonya bisa dicetak dengan tanda kerusakan (**Marked**), tanpa tanda (**Without markers**), atau keduanya (**Both**). Klik **Print or save PDF** untuk mencetak |
| **Repair rates** | Harga yang dipakai untuk perkiraan biaya |
| **Approvals** | Khusus supervisor dan admin: scan yang menunggu disetujui, dan yang di-flag |
| **CCTV** | Menonton gate, mengambil gambar untuk diperiksa, dan memutar ulang rekaman |
| **Accounts** | Khusus admin: menambah petugas dan supervisor, mengganti password, dan menonaktifkan akun |
| **Camera setup** | Khusus admin: menyambungkan kamera CCTV, memilih kondisi cuaca, dan kalibrasi ukuran |
| **Messages** | Pesan antara petugas dan supervisor |
| **Sync & rates** | Apa saja yang sedang tersambung (database dan CCTV), dan versi harga yang dipakai |
| Ikon lonceng | Untuk semua akun: scan yang punya kerusakan atau tiang bengkok dan belum direview, termasuk yang bertambah rusak. Scan tanpa temuan tidak muncul di sini; supervisor melihat semua yang menunggu di **Approvals**. Petugas juga diberi tahu saat scan miliknya di-approve atau di-flag. Tanda sudah dibaca mengikuti akun, jadi sama di semua perangkat |

**Entry vs exit** perlu dua scan dari kontainer yang sama: **At exit** saat berangkat, lalu **At entry** saat kembali. Scan yang lebih lama menjadi **Before**, yang lebih baru menjadi **After**. Kalau urutannya terbalik, aplikasi tetap membandingkannya.

Kontainer yang keluar boleh banyak sekaligus, dan urutan kembalinya bebas. Setiap kontainer dicocokkan dengan nomornya sendiri. Tabel **Containers** di halaman ini menampilkan semuanya:

| Kolom Result | Artinya |
|---|---|
| **Still out** | Sudah discan keluar, belum kembali |
| **No new damage** | Sudah kembali, tidak ada kerusakan tambahan |
| **More damage** | Sudah kembali, dan ada kerusakan tambahan |
| **Needs your check** | Sudah kembali, tetapi ada bagian yang tidak bisa dibandingkan |
| **No exit scan** | Discan masuk, tetapi tidak pernah discan keluar |

Klik **Open** untuk membandingkan fotonya. Tabel ini memakai 200 scan terbaru.

Kalau mengunggah foto sendiri, **Stage** terisi sendiri dari nomornya: **At entry** kalau scan terakhirnya keluar, selain itu **At exit**. Ganti kalau tidak sesuai. Setelah nomor kontainernya terisi, tulisan di bawah pilihan **Stage** memberi tahu scan mana yang akan jadi pembandingnya, atau mengingatkan kalau belum ada.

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
- **Number not read** berarti nomornya tidak terbaca dengan yakin. Buka scan-nya, klik **Correct OCR**, lalu isi nomornya dari foto belakang. Scan tanpa nomor tidak bisa di-approve atau dibandingkan.
- Semua petugas boleh membetulkan scan otomatis, bukan hanya satu orang.

**Menonton dan memutar ulang.**

- Tabel **Cameras** menampilkan sambungan, resolusi, frame rate, dan berapa kali videonya putus. Kolom **Calibration** menunjukkan kamera mana yang ukurannya sudah dikalibrasi. Admin mengaturnya di **Camera setup**.
- **Live** menampilkan keempat kamera, beserta resolusi dan frame rate yang benar-benar diterima. Kamera yang mati menyambung sendiri setelah hidup lagi.
- **Unstable** berarti videonya sempat putus dalam 10 menit terakhir.
- **View this angle in the inspection** membuka sisi yang sama di **Gate inspection**, pada scan yang sedang dibuka. Kalau belum ada, pilih dulu scan-nya di sana.
- Kamera yang mati lebih dari 30 detik muncul di ikon lonceng, dan tetap di sana sampai hidup lagi. Kamera yang belum pernah dipasang tidak dianggap mati.
- **Take pictures** mengambil gambar semua kamera sekaligus, lalu membuka halaman **Upload photos**. Setiap sisi langsung diperiksa. Periksa **Stage**, cocokkan hasilnya, lalu simpan seperti biasa.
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

1. Buka **Messages**. Ketik nama di **Search by name**, lalu pilih orangnya. Dari **Gate inspection**, tombol **Message** langsung menyertakan scan yang sedang dibuka. Untuk scan dari CCTV, pilih sendiri penerimanya.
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
    A[Scan tersimpan] --> B[Petugas membetulkan<br/>data yang salah]
    B --> C[Supervisor memutuskan<br/>wajar atau ditagih]
    C --> D{Sudah benar?}
    D -- Belum --> E[Flag]
    E --> B
    D -- Sudah --> F[Approve, scan terkunci]
```

Semua scan yang belum disetujui ada di menu **Approvals**, yang terbaru di atas. Menu ini hanya untuk supervisor dan admin. Admin yang bukan supervisor bisa melihat daftarnya, tetapi tidak bisa menyetujui.

Petugas tidak punya menu ini. Scan yang harus dibetulkan, yaitu yang di-flag atau yang nomornya belum benar, ada di **Dashboard**.

Untuk supervisor:

1. Buka **Approvals**, lalu klik **Review** di scan yang mau diperiksa.
2. Cocokkan foto, nomor, dan kerusakannya.
3. Kalau AI menandai sesuatu yang bukan kerusakan, hapus kotaknya lewat **Edit markers**.
4. Klik **Approve** atau **Flag** di bagian atas **Gate inspection**. Sebelum disetujui, aplikasi bertanya sekali lagi; klik **Approve scan** untuk melanjutkan.

Angka di menu berkurang setelah scan diputuskan, bukan setelah dibuka.

Selain dashboard dan menu khusus admin atau supervisor, halamannya sama untuk semua akun. Yang berbeda adalah haknya:

| | Petugas (operator) | Supervisor | Admin |
|---|---|---|---|
| Melihat scan dan laporan | Semua scan di deponya | Semua scan di deponya | Semua scan di deponya |
| Membuat scan | Ya | Ya | Tidak |
| Mengoreksi scan | Yang dibuatnya sendiri dan yang dari CCTV | Semua scan di deponya | Tidak |
| Memutuskan tidak ditagih | Scan yang dibuatnya sendiri dan yang dari CCTV | Semua scan di deponya | Tidak |
| Memutuskan wajar atau ditagih | Tidak | Ya | Tidak |
| Membuka **Approvals** | Tidak | Ya | Ya, hanya melihat |
| Approve dan Flag | Tidak | Ya | Tidak |
| Menghapus scan | Tidak | Tidak | Ya |
| Mengubah harga | Tidak, hanya melihat | Tidak, hanya melihat | Ya |
| Mengelola akun | Tidak | Tidak | Ya |
| Mengatur kamera CCTV | Tidak | Tidak | Ya |
| Berkirim pesan | Ke supervisor | Ke petugas dan supervisor lain | Tidak |

Satu akun bisa punya lebih dari satu peran, misalnya admin sekaligus supervisor. Haknya digabung.

### Mengoreksi scan

Semua perubahan berikut **langsung tersimpan** ke database, tanpa tombol simpan tambahan:

| Yang diubah | Di mana |
|---|---|
| Nomor, tipe, dan plat | **Gate inspection**, tombol **Correct OCR** |
| Kotak kerusakan: tambah, ubah, hapus | **Gate inspection**, tampilan **Damage**, centang **Edit markers**, lalu **Add marker** |
| Kerusakan baru atau lama, ukuran, tingkat, wajar atau tidak, ditagih atau tidak | **Entry vs exit** |
| Approve dan Flag (supervisor) | **Gate inspection** atau **Survey reports** |

- Tulisan **Saving changes** berarti perubahan masih dikirim. Tunggu sampai kembali menjadi **Database connected** sebelum menutup halaman.
- Tulisan **Not saved** berarti perubahan gagal disimpan. Layar kembali menampilkan isi database, jadi ulangi perubahannya.
- Kalau jenis, ukuran, atau tingkat kerusakan diubah, keputusan sebelumnya batal dan perlu diputuskan lagi.
- Di **Entry vs exit**, petugas hanya bisa memilih **Supervisor decides** atau **No charge**. Kalau supervisor sudah memilih **Charge**, petugas tidak bisa menggantinya.
- **Flag** menandai scan yang bermasalah. Scan masih bisa dibetulkan, lalu disetujui.
- **Approve** mengunci scan sebagai bukti. **Setelah itu isinya tidak bisa diubah lagi**, termasuk oleh admin. Admin hanya bisa menghapus scannya. Kerusakan yang belum diputuskan memakai saran aplikasi, dan jumlahnya disebutkan sebelum Anda menyetujui.

Nama petugas dan waktunya tercatat di setiap perubahan.

### Menghapus scan (admin)

1. Buka **History**, atau buka scannya di **Gate inspection**.
2. Klik **Delete**, lalu **Delete scan**.

- Scan hilang dari semua halaman untuk semua akun, dan tidak dipakai lagi untuk perbandingan. Aplikasi tidak punya tombol untuk mengembalikannya.
- Foto dan datanya tetap tersimpan di database sebagai jejak, bersama nama admin yang menghapusnya.
- Scan yang sudah **Approved** juga bisa dihapus. Laporannya ikut hilang, jadi pastikan sudah tidak diperlukan untuk tagihan.

### Menambah akun (admin)

1. Buka menu **Accounts**.
2. Di **Add an account**, isi nama lengkap, username, dan peran: **Operator** atau **Supervisor**.
3. Isi password, minimal 12 karakter. Klik **Show** untuk memeriksanya.
4. Klik **Add account**, lalu berikan username dan password itu langsung ke orangnya.

| Kebutuhan | Caranya |
|---|---|
| Lupa password | Klik **Reset password** di baris orangnya, isi yang baru, lalu **Save password** |
| Orangnya tidak bertugas lagi | Klik **Disable**. Ia langsung keluar dan tidak bisa login. Scan dan pesannya tetap tersimpan |
| Bertugas lagi | Klik **Enable** |

Akun admin tidak bisa dibuat atau diubah dari halaman ini.

### Menyambungkan kamera CCTV (admin)

Minta dulu ke pengelola CCTV: alamat RTSP setiap kamera, serta username dan password yang hanya bisa menonton.

1. Buka menu **Camera setup**, lalu pilih **Exit lane** (jalur keluar) atau **Entry lane** (jalur masuk).
2. Di kamera yang sesuai, klik **Connect camera**.
3. Isi alamat, username, dan password, lalu klik **Save address**. Kalau kameranya menjawab, gambarnya muncul dalam beberapa detik.

Password tidak ditampilkan lagi setelah disimpan. Untuk menggantinya, klik **Change address** dan isi semuanya lagi.

**Kondisi cuaca.** Di **Conditions**, pilih **Daylight**, **Glare** (silau), **Rain** (hujan), atau **Night IR** (malam). Gambar disesuaikan hanya untuk AI; foto yang tersimpan tetap aslinya. Pilihan ini tidak berganti sendiri, jadi kembalikan ke **Daylight** kalau cuacanya sudah normal.

**Kalibrasi**, supaya ukuran kerusakan lebih tepat:

1. Tunggu sampai ada kontainer di depan kamera, lalu klik **Calibrate**.
2. Klik dua ujung sesuatu yang panjang aslinya diketahui, misalnya sisi kiri dan kanan pintu kontainer.
3. Isi panjangnya dalam cm, atau pilih **Container width**, **Container height**, atau **High cube height**.
4. Klik **Save calibration**. Labelnya menjadi **Calibrated**.

Ulangi kalibrasi kalau kameranya digeser atau zoom-nya diubah. Aplikasi tidak bisa mengetahuinya sendiri.

### Mengubah harga

Hanya admin yang bisa mengubah harga.

1. Buka **Repair rates**, lalu ubah harganya. Lihat contoh hasilnya di **Try a calculation**.
2. Centang **These are the depot's official prices** kalau itu memang tarif resmi. Selama belum dicentang, laporan menulis bahwa harganya contoh.
3. Klik **Save rates**.

Harga baru berlaku untuk scan berikutnya. **Scan lama tetap memakai harga saat scan itu disimpan.**

## 5. Cara membaca hasil

- **Kerusakan** adalah temuan AI, jadi tetap perlu diperiksa orang. AI bisa menemukan kerusakan di satu gambar, tetapi melewatkannya di gambar lain dari kontainer yang sama. AI juga bisa menandai benda di luar kontainer, misalnya atap bangunan di belakangnya. Selalu lihat isi kotaknya, bukan hanya jumlahnya. Temuan dengan keyakinan rendah juga ditampilkan, jadi hapus tanda yang keliru lewat **Edit markers**.
- **Tiang pintu** hanya info tambahan. Model masih sering menilai tiang bengkok sebagai lurus, jadi selalu periksa langsung.
- **Lubang** baru dari AI belum ditagih, karena modelnya masih uji coba. Supervisor memeriksa fotonya, lalu klik **Confirm hole** di **Entry vs exit**. Kalau scan disetujui tanpa konfirmasi, lubang itu tidak ditagih.
- **Luas dan panjang** diperkirakan dari ukuran kotak di foto. Hasilnya lebih tepat kalau sudut kontainernya diketahui atau kameranya sudah dikalibrasi. Kalau sudah diukur langsung, isi luasnya dalam cm² di **Entry vs exit**, kolom **Size**. Untuk penyok, dalamnya (mm) juga bisa diisi di sana. Keparahan dan harganya ikut dihitung ulang. Kosongkan untuk kembali ke perkiraan.
- **Biaya** adalah luas × harga per cm² × faktor keparahan. Rumusnya ditulis di bawah setiap harga. Selama tertulis **example prices**, jangan dipakai untuk menagih.
- **Label "New"** adalah saran: di foto Before tidak ada kerusakan sejenis di tempat yang kira-kira sama. Sudut foto yang berbeda bisa membuatnya keliru, jadi betulkan di kolom **Since** kalau perlu. **Not compared** berarti belum ada scan pembanding.
- **Tingkat keparahan** penyok dan karat dihitung dari perkiraan luas. Jenis lain selalu mulai dari Minor. Scan lama tetap memakai tingkat yang dulu.
- **Not checked** pada segel dan plakat bahan berbahaya berarti belum ada data pemeriksaannya.

## 6. Kalau ada masalah

| Yang muncul | Yang dilakukan |
|---|---|
| "This browser cannot play the video" | Simpan videonya sebagai MP4 (H.264), lalu pilih lagi |
| Halaman tidak bisa dibuka | Pastikan perangkat terhubung ke jaringan atau VPN yang sama dengan server |
| "That username and password do not match" | Periksa username dan password, atau minta bantuan admin |
| "Too many failed attempts for this account" | Tunggu lima menit, lalu coba lagi. Kalau lupa password, minta bantuan admin |
| "This file type is not accepted, or the file is damaged" | Simpan ulang sebagai PDF atau JPG, lalu kirim lagi |
| "You are sending too fast" | Tunggu satu menit, lalu kirim lagi |
| "The container number could not be read" | Isi nomor, tipe, dan plat secara manual, atau ulangi dengan foto yang lebih jelas |
| "Damage could not be checked" atau "The damage model could not process this photo" | Kalau ada tombol **Re-analyse photo**, klik lalu pilih fotonya lagi. Kalau tidak ada, klik **Analyse photo** sekali lagi |
| "Not saved. Data scan ditolak" | Periksa nomor kontainer: 4 huruf, 7 angka, dan check digit harus cocok |
| "Not saved. Scan gagal disimpan" | Jangan refresh. Klik **Finish inspection** lagi. Kalau tetap gagal, hubungi admin |
| "Your account is not allowed to change this scan" | Scan itu dibuat orang lain, atau perubahannya hanya boleh dilakukan supervisor. Kirim pesan ke supervisor |
| "The server could not be reached" | Tunggu sebentar, halaman mencoba lagi sendiri. Kalau tetap muncul, hubungi admin |
