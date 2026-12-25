-- Hasil cek tiang pintu di foto belakang. Hanya menambah satu kolom kosong; data lama tidak diubah.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- NULL berarti tidak diperiksa, [] berarti diperiksa tetapi tiang tidak ditemukan
ALTER TABLE scanner.captures ADD COLUMN locking_bars jsonb
    CONSTRAINT captures_locking_bars_check
    CHECK (locking_bars IS NULL OR (side = 'REAR' AND jsonb_typeof(locking_bars) = 'array'));

-- Aplikasi boleh membaca dan mengisi saat scan disimpan; tidak boleh mengubahnya setelah itu
GRANT SELECT (locking_bars), INSERT (locking_bars) ON scanner.captures TO scanner_runtime;
COMMIT;
