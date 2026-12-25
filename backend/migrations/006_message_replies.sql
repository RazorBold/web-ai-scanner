-- Balasan pesan. Hanya menambah satu kolom kosong; pesan lama tidak diubah.
BEGIN;
SET LOCAL ROLE scanner_migrator;
SET LOCAL lock_timeout = '5s';

-- NULL berarti pesan biasa. Hak INSERT dan SELECT dari 002 sudah mencakup kolom baru
ALTER TABLE scanner.messages ADD COLUMN reply_to_id uuid
    CONSTRAINT messages_reply_to_fkey REFERENCES scanner.messages (id)
    CONSTRAINT messages_reply_to_check CHECK (reply_to_id <> id);
COMMIT;
