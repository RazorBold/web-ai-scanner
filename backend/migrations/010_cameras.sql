-- Setelan kamera gate yang diatur admin. Tabel cameras dari rancangan awal tidak dipakai dan tidak diubah.
-- Hanya menambah tabel dan satu kolom kosong; data lama tidak diubah. Aman dijalankan ulang.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL ROLE scanner_migrator;

CREATE TABLE IF NOT EXISTS scanner.camera_settings (
    -- Sama dengan nama di cctv/mediamtx.yml. Kamera jalur masuk berawalan entry_
    id text PRIMARY KEY CHECK (id ~ '^(entry_)?(rear|left|right|top)$'),
    -- Berisi password kamera, jadi tidak pernah dikirim ke browser
    source_url text CHECK (char_length(source_url) <= 500 AND source_url ~ '^rtsps?://'),
    conditions text NOT NULL DEFAULT 'DAYLIGHT' CHECK (conditions IN ('DAYLIGHT', 'GLARE', 'RAIN', 'NIGHT_IR')),
    -- Lebar nyata yang terlihat kamera, diukur di permukaan kontainer
    scene_width_cm numeric(6,1) CHECK (scene_width_cm BETWEEN 20 AND 5000),
    calibrated_width integer CHECK (calibrated_width > 0),
    calibrated_height integer CHECK (calibrated_height > 0),
    calibrated_at timestamptz,
    updated_by uuid REFERENCES scanner.users (id),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    CONSTRAINT camera_settings_calibration_complete
        CHECK (num_nulls(scene_width_cm, calibrated_width, calibrated_height, calibrated_at) IN (0, 4))
);
GRANT SELECT, INSERT, UPDATE ON scanner.camera_settings TO scanner_runtime;

-- Lebar yang berlaku saat foto diambil, supaya kalibrasi baru tidak mengubah ukuran di laporan lama
ALTER TABLE scanner.captures ADD COLUMN IF NOT EXISTS scene_width_cm numeric(6,1)
    CONSTRAINT captures_scene_width_check CHECK (scene_width_cm BETWEEN 20 AND 5000);
GRANT SELECT (scene_width_cm), INSERT (scene_width_cm) ON scanner.captures TO scanner_runtime;
COMMIT;
