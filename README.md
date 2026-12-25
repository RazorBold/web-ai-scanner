# Web AI Scanner

Aplikasi untuk memeriksa kontainer dari foto: membaca nomor, tipe, dan plat, lalu menandai kerusakan.

- [Panduan Pengguna](docs/PANDUAN-PENGGUNA.md): cara memakai aplikasi
- [Dokumentasi Teknis](docs/DOKUMENTASI.md): arsitektur, API, dan cara memperbarui server
- [PRD](PRD.md): kebutuhan dan rencana produk

Frontend memakai [Next.js](https://nextjs.org), backend memakai FastAPI, dan data disimpan di PostgreSQL. Login dan scan hanya berfungsi kalau backend bisa dijangkau dengan nama `web-ai-scanner-backend`, yaitu di jaringan Docker server.
