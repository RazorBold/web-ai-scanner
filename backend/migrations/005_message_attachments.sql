-- Gambar dan dokumen di pesan. Hanya menambah satu tabel baru; tabel messages tidak diubah.
BEGIN;
SET LOCAL ROLE scanner_migrator;

CREATE TABLE scanner.message_attachments (
    id uuid PRIMARY KEY,
    -- Satu pesan paling banyak satu lampiran
    message_id uuid NOT NULL UNIQUE REFERENCES scanner.messages (id),
    object_key text NOT NULL UNIQUE CHECK (char_length(object_key) BETWEEN 1 AND 1024),
    file_name text NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 150),
    media_type text NOT NULL,
    byte_size bigint NOT NULL CHECK (byte_size > 0),
    sha256 bytea NOT NULL CHECK (octet_length(sha256) = 32),
    -- Hanya untuk gambar
    width_px integer CHECK (width_px > 0),
    height_px integer CHECK (height_px > 0),
    -- false berarti isi pesan hanya nama filenya, karena dikirim tanpa keterangan
    has_caption boolean NOT NULL,
    CHECK ((width_px IS NULL) = (height_px IS NULL))
);

-- Aplikasi tidak boleh mengganti atau menghapus lampiran yang sudah terkirim
GRANT SELECT, INSERT ON scanner.message_attachments TO scanner_runtime;
COMMIT;
