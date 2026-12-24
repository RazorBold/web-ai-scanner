-- Pesan antara petugas dan supervisor. Hanya menambah satu tabel baru.
BEGIN;
SET LOCAL ROLE scanner_migrator;

CREATE TABLE scanner.messages (
    id uuid PRIMARY KEY,
    site_id uuid NOT NULL REFERENCES scanner.sites (id),
    sender_id uuid NOT NULL REFERENCES scanner.users (id),
    recipient_id uuid NOT NULL REFERENCES scanner.users (id),
    inspection_id uuid REFERENCES scanner.inspections (id),
    body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    read_at timestamptz CHECK (read_at >= created_at),
    CHECK (sender_id <> recipient_id)
);

CREATE INDEX messages_sender_idx ON scanner.messages (sender_id, recipient_id, created_at);
CREATE INDEX messages_recipient_idx ON scanner.messages (recipient_id, sender_id, created_at);

-- Aplikasi boleh membaca, mengirim, dan menandai sudah dibaca; tidak boleh mengubah isi atau menghapus
GRANT SELECT, INSERT, UPDATE (read_at) ON scanner.messages TO scanner_runtime;
COMMIT;
