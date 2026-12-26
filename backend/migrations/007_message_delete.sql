-- Hapus pesan. Hanya menambah satu kolom kosong; tidak ada pesan yang dihapus dari tabel.
BEGIN;
SET LOCAL ROLE scanner_migrator;
SET LOCAL lock_timeout = '5s';

-- NULL berarti belum dihapus. Isinya tetap tersimpan sebagai bukti, tetapi tidak dikirim lagi ke aplikasi
ALTER TABLE scanner.messages ADD COLUMN deleted_at timestamptz
    CONSTRAINT messages_deleted_at_check CHECK (deleted_at >= created_at);

GRANT UPDATE (deleted_at) ON scanner.messages TO scanner_runtime;
COMMIT;
