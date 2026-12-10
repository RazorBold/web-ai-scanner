# Product Requirements Document (PRD): Web AI Scanner — Container Damage Detection (CDD)

| Atribut | Detail |
| :--- | :--- |
| **Nama Produk** | Web AI Scanner — Container Damage Detection (CDD) |
| **Versi Dokumen** | v1.0 |
| **Tanggal** | 9 Desember 2026 |
| **Status** | Draft — Siap Review Stakeholder |
| **Target Deployment** | Cloud, On-Premises, dan Hybrid (Edge-to-Cloud) |

---

## 1. Ringkasan Eksekutif (Executive Summary)

**Web AI Scanner (CDD)** adalah platform inspeksi eksterior kontainer berbasis kecerdasan buatan (*Computer Vision* & *Deep Learning*) yang dirancang untuk mengotomatiskan pendeteksian kerusakan, pengenalan identitas kontainer (OCR), penilaian risiko, estimasi biaya perbaikan, serta pelaporan *real-time* di pelabuhan, depo kontainer, fasilitas logistik, dan gudang.

### 1.1 Latar Belakang Masalah
1. **Inspeksi Manual Lambat & Rentan *Human Error***: Pemeriksaan fisik kontainer satu per satu di gerbang masuk/keluar (*Gate-In/Gate-Out*) memakan waktu lama, menyebabkan antrean truk (*bottleneck*), dan kualitasnya bergantung pada kejelian petugas.
2. **Sengketa Klaim Kerusakan (*Dispute*)**: Tanpa dokumentasi visual yang terstandarisasi dan perbandingan historis (*before-after*), sering terjadi perselisihan antara pemilik kontainer (*shipping line*), perusahaan logistik, depo, dan pihak asuransi mengenai kapan dan di mana kerusakan terjadi.
3. **Keterbatasan Kondisi Lapangan**: Operasi pelabuhan dan gudang berjalan 24/7 dalam berbagai kondisi cuaca (hujan, silau matahari, *backlighting*, hingga malam hari) yang menyulitkan inspeksi visual konsisten.
4. **Data Terfragmentasi**: Hasil pencatatan manual sering terpisah dari *Port Management System* (PMS), *Warehouse Management System* (WMS), dan platform pelacakan logistik.

### 1.2 Solusi yang Ditawarkan
Web AI Scanner menyediakan antarmuka web terpadu (*Live Feed*, *Defect Markers*, *Heat Map*, *Cost Estimation Mapping*, dan *Survey Report*) yang memproses tangkapan kamera portal/gantry secara otomatis maupun foto dari kamera seluler (*Mobile Camera*), menghasilkan data terstruktur yang langsung tersinkronisasi dengan sistem operasional eksisting.

---

## 2. Tujuan Produk & Metrik Keberhasilan (Goals & KPIs)

| Tujuan Bisnis | Indikator Keberhasilan (KPI) | Target |
| :--- | :--- | :--- |
| **Mempercepat Proses Inspeksi** | Waktu rata-rata inspeksi per kontainer di gerbang | ≤ 5 detik (otomatis setelah melintas portal) |
| **Meningkatkan Akurasi Deteksi** | *Precision* & *Recall* deteksi cacat utama (*Dent, Rust, Hole, Crack, Seal*) | F1-Score ≥ 90% pada kondisi standar & ≥ 85% pada kondisi ekstrem |
| **Akurasi Pengenalan Identitas** | Akurasi OCR *Container ID* (ISO 6346) & *ISO Type Code* | ≥ 97% (dengan validasi *check digit* otomatis) |
| **Mengurangi Beban Kerja Manual** | Persentase kontainer yang lolos verifikasi otomatis tanpa edit manual (*Straight-Through Processing*) | ≥ 80% |
| **Integrasi Operasional** | Ketersediaan data inspeksi di PMS/WMS setelah *capture* | Real-time (≤ 10 detik via Webhook/API) |

---

## 3. Target Pengguna & Hak Akses (User Personas & RBAC)

| Peran (Role) | Deskripsi & Kebutuhan Utama | Hak Akses Utama |
| :--- | :--- | :--- |
| **Gate Operator / Inspector** | Petugas lapangan/pos gerbang yang memantau *Live Feed*, menerima *alert* anomali, dan memverifikasi hasil OCR/deteksi jika ada keraguan. | View *Live Feed*, terima *Alert*, verifikasi/koreksi OCR & label cacat, *upload* foto via *Mobile Camera*. |
| **Yard / Warehouse Manager** | Manajer operasional yang meninjau laporan inspeksi (*To Be Reviewed*), menyetujui EIR, memantau tren kerusakan, dan memantau status sinkronisasi. | Semua akses Operator + *Approve/Reject* laporan, lihat *History Log*, akses *Historical Comparison*, unduh laporan. |
| **M&R (Maintenance & Repair) Estimator** | Tim pemeliharaan yang menghitung luas kerusakan ($\text{cm}^2$) dan estimasi biaya perbaikan kontainer. | Akses *Cost Estimation Mapping*, ubah matriks tarif perbaikan (*Rate Card*), ekspor laporan estimasi biaya. |
| **System / IT Administrator** | Admin infrastruktur yang mengelola kamera, node Edge/Cloud, manajemen user, dan integrasi PMS/WMS/TMS. | Konfigurasi kamera RTSP/ONVIF, manajemen user & RBAC, konfigurasi *Webhook/API Key*, manajemen retensi penyimpanan. |
| **External System (API Client)** | Sistem PMS, WMS, atau platform logistik yang mengonsumsi data dan mengirim pemicu (*trigger*) inspeksi. | Akses REST API & penerima *Webhook* berdasarkan *token/scope*. |

---

## 4. Ruang Lingkup & Metode Pengambilan Gambar (Capture Modes)

Sistem mendukung **3 metode akuisisi citra** agar fleksibel untuk berbagai skala fasilitas:

1. **Automated Gate / Gantry Multi-Camera Portal (Real-Time)**
   - Mendukung minimal 4 sudut kamera serentak: `LEFT`, `RIGHT`, `TOP/ROOF`, dan `REAR/DOOR` (opsional `FRONT`).
   - Pemicu otomatis (*auto-trigger*) via sensor *loop detector*, *LiDAR/motion trigger*, atau integrasi *gate barrier*.
2. **Mobile Camera / Handheld Upload (On-Demand)**
   - Petugas lapangan mengunggah foto per sisi kontainer (mis. `1_LEFT_external`, `4_LEFT_external`) melalui web mobile saat inspeksi di *yard* atau area tanpa portal kamera.
3. **Batch Upload / Retrospective Audit**
   - Unggah sekumpulan gambar/video dari rekaman CCTV untuk pemrosesan AI secara *batch* (*Batch History*).

### Dukungan Ukuran & Tipe Kontainer
- **Ukuran**: 10ft, 20ft, 40ft, 40ft High Cube, 45ft.
- **Tipe**: Dry Van (`22G1`, `42G1`, `45G1`), Reefer (`22R1`, `45R1`), Open Top, Flat Rack, Tank Container.

---

## 5. Persyaratan Fungsional (Functional Requirements)

### 5.1 AI Exterior Damage & Anomaly Detection (`FR-01`)
Sistem wajib menggunakan model *Deep Learning* (deteksi objek & segmentasi instan) untuk mengenali kondisi eksterior berikut:
- **Struktural & Permukaan**:
  - `Dent` (penyok) & `Deformation / Bending` (perubahan bentuk rangka/panel).
  - `Scratch` (goresan), `Crack` (retak), `Hole` (lubang/celah tembus).
  - `Rust / Corrosion` (karat ringan hingga berat) & `Stain` (noda minyak/kimia/kotoran).
  - Label gabungan bila beririsan, misalnya `DENT AND RUST`.
- **Keamanan & Kepatuhan**:
  - `Seal Anomaly Detection`: Mendeteksi keberadaan dan integritas segel pintu kontainer (`Intact`, `Missing`, `Damaged`, `Replaced/Tampered`).
  - `Hazmat / Placard Detection`: Mendeteksi ada/tidaknya stiker muatan berbahaya (*Hazmat*) atau menampilkan `N/A` jika tidak ditemukan.
- **Klasifikasi Tingkat Keparahan (Severity)**:
  - Mengelompokkan tiap temuan ke level seperti `Slightly / Minor` (mis. *Slightly Rust*, *Small Dent*), `Moderate`, dan `Major / Critical`.

### 5.2 AI OCR & Asset Recognition (`FR-02`)
- **Container ID Recognition**: Membaca kode pemilik (4 huruf), nomor seri (6 digit), dan *check digit* (1 digit) sesuai standar **ISO 6346** (contoh: `MEDU 304005 7`, `MSKU 974270 5`, `MRSU 443562 5`).
- **Validasi Check Digit Otomatis**: Menandai skor kepercayaan (*confidence score*) dan memberi peringatan jika *check digit* hasil OCR tidak valid secara matematis.
- **ISO Size & Type Code Recognition**: Membaca kode tipe ISO (mis. `22G1`, `45G1`) dan memetakannya otomatis ke kapasitas (`20ft`, `40ft`, `45ft`) dan tipe (`Dry`, `Reefer`, dll.).
- **Trailer / Truck License Plate Recognition**: Membaca pelat nomor truk/trailer (mis. `UP 78 CK 1958`) untuk menautkan kontainer dengan kendaraan pembawa.
- **Visual Confirmation Panel**: Menampilkan potongan gambar (*cropped zoom*) teks Container ID dan ISO Code tepat di sebelah teks hasil OCR pada dashboard agar operator dapat memvalidasi dalam < 1 detik.

### 5.3 Multi-Mode AI Visualization di Web Dashboard (`FR-03`)
Antarmuka inspeksi harus menyediakan pengalih tampilan (*view switcher*) untuk setiap hasil tangkapan kamera:
1. **Raw Image View**: Tampilan citra asli dengan timestamp dan label kamera (`LEFT`, `RIGHT`, `TOP`, `REAR`).
2. **Defect Markers View**:
   - Menampilkan *bounding box* bernomor urut (`1, 2, 3...`) dengan kode warna per jenis/keparahan cacat.
   - Daftar ringkasan bernomor di bagian bawah/samping frame (contoh: `24. RUST - MINOR`, `25. DENT - MINOR`).
3. **Heat Map View**:
   - Visualisasi peta panas (*overlay* intensitas warna biru–hijau–kuning–merah) yang menunjukkan titik konsentrasi kerusakan pada permukaan termasuk bagian atap (*roof*).
4. **Cost Estimation Mapping**:
   - *Overlay* masker segmentasi poligon pada area kerusakan.
   - Menghitung estimasi **Total Damage Area** ($\text{cm}^2$) dengan kalibrasi perspektif kamera/dimensi standar kontainer.
   - Menghitung **Estimated Repair Cost** berdasarkan *Rate Card* yang dapat dikonfigurasi (mendukung multi-mata uang seperti `IDR`, `USD`, `INR`).
   - Menampilkan rincian per kategori cacat (misal: `Rust - Minor: 4,727 cm²` vs `Dent - Minor: 4,537 cm²`).
- **Multi-Angle Sidebar**: Saat melihat satu sudut secara penuh, sudut kamera lain tampil sebagai *thumbnail* di panel kanan lengkap dengan ringkasan luas kerusakan dan estimasi biaya masing-masing sisi.

### 5.4 Risk Classification & Real-Time Anomaly Alerts (`FR-04`)
- **Risk Scoring Engine**: Menghitung level risiko kontainer secara keseluruhan (`Low`, `Medium`, `High / Critical`) berdasarkan kombinasi:
  - Jenis cacat kritis (contoh: `Hole`, `Deformation` berat pada *corner post*, `Seal Anomaly`).
  - Akumulasi luas kerusakan ($\text{cm}^2$) atau jumlah cacat per panel.
- **Real-Time Alerts**:
  - Memicu notifikasi instan pada Web Dashboard (pop-up/banner + indikator status merah) ketika anomali/risiko tinggi terdeteksi.
  - Menyimpan *snapshot* gambar beranotasi dan catatan insiden secara otomatis.
  - Mengirim notifikasi eksternal via Webhook/Email/Messaging (opsional per aturan).

### 5.5 Historical Image Comparison (`FR-05`)
- Mencari histori inspeksi sebelumnya berdasarkan `Container ID` yang sama (misal membandingkan kondisi `At Entry` vs `At Exit`, atau kunjungan sebelumnya).
- Menampilkan tampilan **perbandingan berdampingan (*side-by-side*)** antara foto historis dan foto terbaru.
- **New vs Pre-existing Damage Tagging**: Menandai temuan kerusakan baru (*Newly Detected Damage*) yang belum ada pada catatan historis sebelumnya untuk memudahkan penanganan klaim.

### 5.6 Automated Inspection Report Generation & Review Workflow (`FR-06`)
- **Generasi Laporan Instan**: Begitu pemindaian selesai, sistem langsung membentuk draf laporan inspeksi (*Survey Report*) dengan nomor laporan unik (contoh: `R2026012905391700`).
- **Struktur Laporan (Web & Ekspor PDF)**:
  - **Header Metadata**: `Captured By`, `Contact`, `Stage` (`At Entry` / `At Exit` / `In Yard`), `Carrier Type`, `Source` (`Gate CCTV` / `Mobile Camera`), `Entry Date`, `Survey Date`, `Report Number`, `Container ID`, `Container Capacity`, `ISO Code`, `Type`, `Manager`, `Status`.
  - **Tabel Detail Cacat**: Kolom `No`, `Defect Type & Severity` (mis. `SLIGHTLY RUST`, `SMALL DENT`), `Side` (`LEFT`, `RIGHT`, `TOP`, `FRONT`, `REAR`), `Section / Panel Index` (mis. `2`, `3`, `4`), `Area (cm²)`, `Est. Cost`.
  - **Lampiran Visual Per Sisi**: Pasangan gambar `(Original)` dan `(With Defects)` dengan kotak bernomor dan legenda di bagian bawah gambar.
- **Alur Tinjau (*Human-in-the-Loop Workflow*)**:
  - Status laporan: `To Be Reviewed` → `Reviewed / Approved` / `Flagged / Disputed`.
  - Operator/Manager dapat menambah, menghapus, atau mengubah klasifikasi kotak deteksi serta mengoreksi hasil OCR sebelum mengunci laporan final (*Audit-logged*).

### 5.7 Intelligent Data Management & History Log (`FR-07`)
- **History Log**: Tabel riwayat seluruh inspeksi dengan filter pencarian cepat:
  - `Container ID`, `Trailer Plate`, `Report Number`, `Tanggal/Rentang Waktu`, `Stage`, `Lokasi/Gate`, `Tipe Kerusakan`, `Tingkat Risiko`, dan `Status Review`.
- **Batch History & Cloud Sync**:
  - Menampilkan daftar tangkapan terbaru (*Batch History*) dan status sinkronisasi data dari *Edge Node* ke *Cloud Storage* (`Synced`, `Pending`, `Failed/Retry`).
- **Kebijakan Retensi Data**: Admin dapat mengatur masa simpan gambar mentah (*raw*) dan gambar beranotasi sesuai kebutuhan audit (mis. 90 hari, 1 tahun, 5 tahun).

### 5.8 System Integration — PMS, WMS & Logistics Platforms (`FR-08`)
- **API & Webhook Standar**:
  - **Inbound API**: Menerima perintah pemicu kamera (*trigger capture*), data referensi kontainer/manifest (*pre-advice* dari PMS/WMS), dan jadwal kedatangan truk.
  - **Outbound Webhook & REST API**: Mengirim payload JSON berisi `Container ID`, `ISO Code`, `Trailer Plate`, `Risk Level`, `Defect List`, `Total Damage Area`, `Est. Repair Cost`, URL gambar, dan tautan/file PDF laporan.
- **Integrasi Spesifik Domain**:
  - **PMS (Port Management System / TOS)**: Sinkronisasi *Equipment Interchange Receipt* (EIR), status gate-in/gate-out, dan penentuan jalur (*routing*) kontainer ke *yard* atau area perbaikan (*M&R block*).
  - **WMS (Warehouse Management System)**: Pencatatan kondisi kontainer saat penerimaan/pengiriman barang gudang untuk menjamin keamanan kargo dari kontaminasi/kebocoran.
  - **Logistics Tracking Platforms (TMS)**: Pembaruan status kondisi aset secara terpusat di sepanjang rantai pasok.

---

## 6. Persyaratan Non-Fungsional (Non-Functional Requirements)

| Kategori | Persyaratan Spesifik |
| :--- | :--- |
| **Adaptabilitas Lingkungan** | Model AI dilatih dan dilengkapi *pre-processing* untuk beroperasi stabil pada kondisi *strong sunlight*, *backlighting*, bayangan tajam, hujan, kabut ringan, dan pencahayaan malam hari (dibantu iluminasi LED/IR di gerbang). |
| **Performa & Latensi** | - Pemrosesan 4 sudut kamera + OCR + klasifikasi risiko: ≤ 5 detik per kendaraan.<br>- Waktu render PDF laporan lengkap: ≤ 3 detik.<br>- *Live Feed* di Web UI menggunakan streaming latensi rendah (WebRTC/HLS/MJPEG adaptif). |
| **Opsi Deployment Fleksibel** | - **On-Premises**: Berjalan penuh di server lokal (GPU) milik pelabuhan/gudang tanpa ketergantungan internet.<br>- **Cloud**: Penyimpanan dan inferensi terpusat di cloud.<br>- **Hybrid Edge-Cloud**: Inferensi *real-time* di perangkat Edge dekat gerbang untuk mencegah keterlambatan saat koneksi internet terputus, lalu *Cloud Sync* otomatis saat koneksi pulih. |
| **Keamanan & Auditabilitas** | - Autentikasi berbasis peran (RBAC) + HTTPS/TLS 1.3 + enkripsi data *at-rest* (AES-256).<br>- *Immutable Audit Trail*: setiap pengeditan manual pada hasil OCR, *bounding box*, atau status laporan mencatat ID user, waktu, dan nilai sebelum/sesudah. |
| **Skalabilitas & Ketersediaan** | - Mendukung penambahan *camera stream* baru melalui konfigurasi web tanpa henti layanan.<br>- Target *uptime* sistem gerbang ≥ 99.5%. |

---

## 7. Arsitektur Sistem & Alur Kerja (Architecture & Flows)

### 7.1 Arsitektur Hybrid Edge-to-Cloud
```mermaid
flowchart LR
    subgraph Field["Area Gerbang / Yard"]
        CAM["Multi-Angle CCTV (Left, Right, Top, Rear)"]
        MOB["Mobile Camera (Petugas)"]
        TRIG["Gate Sensor / Loop Detector"]
    end

    subgraph Edge["Edge / On-Premises Node"]
        ING["Stream Ingest & Frame Selector"]
        AI_DET["AI Damage & Seal Model"]
        AI_OCR["AI OCR (ISO 6346 & Plate)"]
        AI_COST["Area & Cost Estimator"]
        LOCAL_DB["Local Cache & Buffer Storage"]
    end

    subgraph Cloud["Web AI Scanner Platform (Cloud / Central Server)"]
        API["Core API & Workflow Engine"]
        HIST["Historical Comparison Engine"]
        RPT["PDF Report Generator"]
        WEB["Web Dashboard UI"]
        DB["Central DB & Object Storage"]
    end

    subgraph Ext["Sistem Eksternal"]
        PMS["Port Management System (PMS)"]
        WMS["Warehouse Management System (WMS)"]
        TMS["Logistics Tracking / Alert Channels"]
    end

    TRIG --> ING
    CAM --> ING
    MOB --> API
    ING --> AI_DET
    ING --> AI_OCR
    AI_DET --> AI_COST
    AI_DET --> LOCAL_DB
    AI_OCR --> LOCAL_DB
    AI_COST --> LOCAL_DB
    LOCAL_DB -->|"Cloud Sync"| API
    API --> HIST
    API --> RPT
    API --> DB
    API --> WEB
    API <-->|"REST API / Webhook"| PMS
    API <-->|"REST API / Webhook"| WMS
    API -->|"Alerts & Tracking"| TMS
```

### 7.2 Alur Proses Inspeksi Otomatis (*End-to-End Flow*)
```mermaid
sequenceDiagram
    participant G as Gate Sensor / Camera
    participant AI as AI Engine (OCR & Defect)
    participant HC as Historical Comparison
    participant UI as Web AI Scanner UI
    participant OP as Operator / Manager
    participant EXT as PMS / WMS

    G->>AI: Kirim frame multi-sudut saat truk melintas
    AI->>AI: Deteksi Container ID (ISO 6346), ISO Code, Pelat Truk & Seal
    AI->>AI: Deteksi Defect, Segmentation Area (cm²), Severity & Heatmap
    AI->>HC: Cari histori Container ID sebelumnya
    HC-->>AI: Tandai Pre-existing vs New Damage
    AI->>UI: Tampilkan hasil real-time + Generate Draft Report
    alt Risiko Tinggi / Anomali Terdeteksi
        AI->>UI: Picu Real-Time Alert
        AI->>EXT: Kirim Anomaly Webhook
    end
    OP->>UI: Tinjau Defect Markers / Heat Map / Cost Mapping
    OP->>UI: Koreksi (jika perlu) & Approve Laporan
    UI->>EXT: Sinkronisasi Laporan Final & PDF ke PMS/WMS
```

---

## 8. Spesifikasi Antarmuka Web (UI/UX Guidelines)

Berdasarkan kebutuhan operasional, aplikasi **Web AI Scanner** terdiri dari modul navigasi utama berikut:

1. **Sidebar Navigasi**:
   - `Camera Streams`: Manajemen & status kesehatan koneksi kamera (Online/Offline, FPS, posisi sudut).
   - `Live Feed`: Pemantauan *real-time* gerbang aktif (`LIVE_STREAM_ACTIVE`), dilengkapi panel kiri berisi:
     - `Container ID`, `ISO Classification`, `Hazmat`, `Seals`.
     - `Visual Confirmation` (potongan gambar OCR yang diperbesar).
     - `Trailer / Vehicle Plate` & `Batch History` (thumbnail hasil pindaian terakhir).
   - `Inspection Detail (Multi-View)`:
     - Tab pengalih tampilan: **Raw Image** | **Defect Markers View** | **Heat Map View** | **Cost Estimation Mapping**.
     - Panel kanan menampilkan *thumbnail* 4 sudut kamera sekaligus dengan ringkasan luas kerusakan & estimasi biaya.
   - `History Log & Comparison`: Daftar riwayat inspeksi, pencarian, filter status (`To Be Reviewed`, `Approved`), dan tampilan banding *Historical Comparison*.
   - `Reports`: Pratinjau dan unduh laporan PDF terstandarisasi (`Original` vs `With Defects` + Tabel Item Kerusakan).
   - `Cloud Sync`: Monitor antrean sinkronisasi data dari lokal ke cloud (untuk mode hybrid).
   - `Settings & Integrations`: Pengaturan *Rate Card* biaya perbaikan, ambang batas (*threshold*) risiko & alert, manajemen user, dan konfigurasi Webhook/API PMS & WMS.

---

## 9. Model Data Konseptual (Ringkasan Entitas)

```mermaid
erDiagram
    CONTAINER ||--o{ INSPECTION : has
    INSPECTION ||--|{ CAMERA_CAPTURE : contains
    CAMERA_CAPTURE ||--o{ DEFECT_ITEM : detects
    INSPECTION ||--o| REPORT : generates
    INSPECTION ||--o{ ALERT_EVENT : triggers
    INSPECTION ||--o{ INTEGRATION_LOG : syncs

    CONTAINER {
        string container_id PK
        string iso_code
        string capacity
        string container_type
    }
    INSPECTION {
        string inspection_id PK
        string container_id FK
        string stage
        string source
        string trailer_plate
        string hazmat_status
        string seal_status
        string risk_level
        float total_damage_area_cm2
        float est_repair_cost
        string status
        datetime survey_date
    }
    CAMERA_CAPTURE {
        string capture_id PK
        string inspection_id FK
        string side
        string raw_image_url
        string annotated_image_url
        string heatmap_image_url
        string segmentation_mask_url
    }
    DEFECT_ITEM {
        string defect_id PK
        string capture_id FK
        string defect_type
        string severity
        string panel_section
        float area_cm2
        float est_cost
        boolean is_new_damage
        json bbox_coords
    }
```

---

## 10. Roadmap Implementasi Bertahap

### Fase 1: MVP — Core Detection, OCR & Web Dashboard
- Integrasi *ingest* multi-kamera & unggah *Mobile Camera*.
- Model AI Deteksi Kerusakan utama (*Dent, Rust, Scratch, Hole, Crack*) + klasifikasi *Severity*.
- AI OCR untuk *Container ID* (validasi ISO 6346), *ISO Code*, dan pelat trailer.
- Web UI: `Live Feed`, `Defect Markers View`, `Heat Map View`, `History Log`, dan ekspor Laporan PDF dasar.
- Sistem *Real-time Alert* di Web UI.

### Fase 2: Intelligence & Automation
- **Seal Anomaly**, **Stain/Corrosion**, dan **Hazmat** detection.
- **Cost Estimation Mapping** (segmentasi area $\text{cm}^2$ + *configurable Rate Card*).
- **Historical Image Comparison** (*Pre-existing vs New Damage* otomatis).
- Dukungan **Hybrid Edge-to-Cloud** beserta modul pemantauan `Cloud Sync`.

### Fase 3: Enterprise Integration & Scale
- Konektor & Webhook siap pakai untuk **PMS**, **WMS**, dan **Logistics Tracking Platforms**.
- Analitik manajemen lanjutan (tren kerusakan per *shipping line*, utilisasi gerbang, statistik akurasi HITL).
- Optimasi model untuk skenario cuaca/cahaya ekstrem lanjutan (*active learning* dari koreksi operator).

---

## 11. Asumsi, Risiko & Pertanyaan Terbuka

### Risiko & Mitigasi
1. **Variasi Perspektif Kamera Memengaruhi Akurasi Luas ($\text{cm}^2$)**:
   - *Mitigasi*: Wajib melakukan kalibrasi kamera (*homography / perspective calibration*) di setiap titik instalasi gerbang agar konversi piksel ke $\text{cm}^2$ akurat.
2. **Kontainer Kotor atau Berstiker Grafis Besar**:
   - *Mitigasi*: Pelatihan model dengan data kontainer beraneka warna dan logo besar (seperti *Maersk*, *Wan Hai*, *Hapag-Lloyd*, *Seaco*) agar logo/bayangan tidak salah dideteksi sebagai karat atau penyok.
3. **Keterlambatan Koneksi Jaringan di Area Pelabuhan**:
   - *Mitigasi*: Inferensi utama tetap dijalankan di *Edge/On-Premises* lokal dan disinkronkan secara asinkron ke cloud.

### Pertanyaan Terbuka untuk Keputusan Stakeholder
1. **Prioritas Deployment Awal**: Apakah target implementasi pertama menggunakan mode **On-Premises penuh** atau **Hybrid Edge-to-Cloud**?
2. **Standar Tarif Perbaikan (*Rate Card*)**: Mata uang default apa yang digunakan untuk estimasi biaya (`IDR` / `USD`), dan apakah sudah tersedia standar tarif IICL (*Institute of International Container Lessors*) dari tim M&R?
3. **Target Integrasi Sistem Eksisting**: Sistem PMS/WMS spesifik apa yang akan diintegrasikan pertama kali (apakah mendukung REST API/Webhook, atau masih menggunakan EDI/FTP/Database bridge)?
4. **Ambang Batas Alur Otomatis vs Review Manual**: Pada tingkat skor risiko atau skor kepercayaan OCR berapa sebuah inspeksi boleh berstatus *Auto-Approved* tanpa harus melalui antrean `To Be Reviewed`?
