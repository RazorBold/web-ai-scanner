-- Admin boleh menghapus scan yang sudah disetujui. Hanya mengganti satu fungsi penjaga; tabel dan data tidak diubah.
-- Selain dihapus (CANCELLED), scan yang disetujui tetap tidak bisa diubah. Aman dijalankan ulang.
BEGIN;
SET LOCAL lock_timeout = '5s';

-- Batal kalau isi fungsinya bukan yang dikenal, supaya aturan lain tidak tertimpa
DO $check$
DECLARE body text;
BEGIN
    SELECT btrim(regexp_replace(prosrc, '\s+', ' ', 'g')) INTO STRICT body
    FROM pg_proc WHERE oid = 'scanner.guard_inspection_workflow()'::regprocedure;
    IF position('OLD.status = ''APPROVED'' AND NEW.status = ''CANCELLED''' IN body) = 0 AND body <>
        'BEGIN IF OLD.status IN (''APPROVED'', ''CANCELLED'') THEN'
        ' RAISE EXCEPTION ''terminal inspection is immutable'' USING ERRCODE = ''23514''; END IF;'
        ' IF NEW.status <> OLD.status AND NOT ('
        ' (OLD.status IN (''DRAFT'', ''FLAGGED'') AND NEW.status IN (''PENDING_REVIEW'', ''CANCELLED''))'
        ' OR (OLD.status = ''PENDING_REVIEW'' AND NEW.status IN (''FLAGGED'', ''APPROVED'', ''CANCELLED''))'
        ' ) THEN RAISE EXCEPTION ''invalid inspection status transition'' USING ERRCODE = ''23514''; END IF;'
        ' IF NEW.status IN (''PENDING_REVIEW'', ''APPROVED'') AND ('
        ' NEW.attested_evidence_version IS DISTINCT FROM NEW.evidence_version'
        ' OR NEW.surveyed_at IS NULL OR NEW.container_number IS NULL'
        ' ) THEN RAISE EXCEPTION ''inspection requires current evidence attestation'' USING ERRCODE = ''23514''; END IF;'
        ' RETURN NEW; END;'
    THEN
        RAISE EXCEPTION 'guard_inspection_workflow berbeda dari yang dikenal, tidak ada yang diubah: %', body;
    END IF;
END $check$;

CREATE OR REPLACE FUNCTION scanner.guard_inspection_workflow() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'pg_temp' AS $function$
BEGIN
    -- Dihapus admin: hanya statusnya yang boleh berubah, isi buktinya tetap
    IF OLD.status = 'APPROVED' AND NEW.status = 'CANCELLED'
        AND to_jsonb(NEW) - ARRAY['status', 'resource_version', 'updated_at']
          = to_jsonb(OLD) - ARRAY['status', 'resource_version', 'updated_at'] THEN
        RETURN NEW;
    END IF;
    IF OLD.status IN ('APPROVED', 'CANCELLED') THEN
        RAISE EXCEPTION 'terminal inspection is immutable' USING ERRCODE = '23514';
    END IF;
    IF NEW.status <> OLD.status AND NOT (
        (OLD.status IN ('DRAFT', 'FLAGGED') AND NEW.status IN ('PENDING_REVIEW', 'CANCELLED'))
        OR (OLD.status = 'PENDING_REVIEW' AND NEW.status IN ('FLAGGED', 'APPROVED', 'CANCELLED'))
    ) THEN
        RAISE EXCEPTION 'invalid inspection status transition' USING ERRCODE = '23514';
    END IF;
    IF NEW.status IN ('PENDING_REVIEW', 'APPROVED') AND (
        NEW.attested_evidence_version IS DISTINCT FROM NEW.evidence_version
        OR NEW.surveyed_at IS NULL OR NEW.container_number IS NULL
    ) THEN
        RAISE EXCEPTION 'inspection requires current evidence attestation' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$function$;
COMMIT;
