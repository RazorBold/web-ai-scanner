# Web AI Scanner

Aplikasi untuk memeriksa kontainer yang lewat di gate. CCTV memotretnya saat keluar dan saat kembali, AI membaca nomor dan menandai kerusakan, lalu kedua hasilnya dibandingkan menjadi laporan.

- [Panduan Pengguna](docs/PANDUAN-PENGGUNA.md): cara memakai aplikasi
- [Panduan Deteksi Kerusakan](docs/PANDUAN-DETEKSI-KERUSAKAN.md): alur karat dan penyok, pemakaian file `.pt`, dan cara menyesuaikannya ke project lain
- [Dokumentasi Teknis](docs/DOKUMENTASI.md): arsitektur, API, dan cara memperbarui server
- [Proof of Concept](docs/POC-Web-AI-Scanner.docx): apa yang sudah terbukti, hasil uji, dan batasannya
- [PRD](PRD.md): kebutuhan dan rencana produk

Frontend memakai [Next.js](https://nextjs.org), backend memakai FastAPI, dan data disimpan di PostgreSQL. Login dan scan hanya berfungsi kalau backend bisa dijangkau dengan nama `web-ai-scanner-backend`, yaitu di jaringan Docker server.
