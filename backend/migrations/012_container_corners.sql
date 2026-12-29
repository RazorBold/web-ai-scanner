-- Empat sudut kontainer di foto. Hanya menambah satu kolom kosong; data lama tidak diubah. Aman dijalankan ulang.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL ROLE scanner_migrator;

-- [[x, y], ...] dalam % ukuran foto: kiri atas, kanan atas, kanan bawah, kiri bawah. NULL berarti tidak diketahui
ALTER TABLE scanner.captures ADD COLUMN IF NOT EXISTS container_corners jsonb
    CONSTRAINT captures_container_corners_check
    CHECK (jsonb_typeof(container_corners) = 'array' AND jsonb_array_length(container_corners) = 4);

-- Aplikasi boleh membaca dan mengisi saat scan disimpan; tidak boleh mengubahnya setelah itu
GRANT SELECT (container_corners), INSERT (container_corners) ON scanner.captures TO scanner_runtime;
COMMIT;
