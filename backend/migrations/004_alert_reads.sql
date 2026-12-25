-- Tanda alert sudah dibaca, per akun. Hanya menambah satu tabel baru.
BEGIN;
SET LOCAL ROLE scanner_migrator;

CREATE TABLE scanner.alert_reads (
    user_id uuid NOT NULL REFERENCES scanner.users (id),
    inspection_id uuid NOT NULL REFERENCES scanner.inspections (id),
    -- REVIEW: menunggu diperiksa. APPROVED dan FLAGGED: keputusan untuk petugas yang memotret
    kind text NOT NULL CHECK (kind IN ('REVIEW', 'APPROVED', 'FLAGGED')),
    read_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    PRIMARY KEY (user_id, inspection_id, kind)
);

GRANT SELECT, INSERT ON scanner.alert_reads TO scanner_runtime;
COMMIT;
