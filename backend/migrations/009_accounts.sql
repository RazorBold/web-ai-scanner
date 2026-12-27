-- Admin mengelola akun lewat aplikasi. Hanya menambah fungsi; tabel dan data tidak diubah. Aman dijalankan ulang.
-- Aplikasi tetap tidak punya hak menulis ke tabel akun. Yang boleh hanya tiga hal di bawah ini,
-- dan tidak satu pun bisa membuat atau mengubah akun admin.
BEGIN;
SET LOCAL ROLE scanner_migrator;

-- Lokasi tempat akun ini menjadi admin
CREATE OR REPLACE FUNCTION scanner.admin_site(actor uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'pg_temp' AS $$
DECLARE found_site uuid;
BEGIN
    SELECT a.site_id INTO found_site
    FROM scanner.access_grants a
    JOIN scanner.users u ON u.id = a.user_id AND u.status = 'ACTIVE'
    JOIN scanner.sites s ON s.id = a.site_id AND s.enabled
    WHERE a.user_id = actor AND a.role_code = 'ADMIN' AND a.gate_id IS NULL
    ORDER BY a.granted_at, a.id LIMIT 1;
    IF found_site IS NULL THEN
        RAISE EXCEPTION 'not an admin' USING ERRCODE = '42501';
    END IF;
    RETURN found_site;
END $$;

-- Kunci akun yang akan diubah. Ditolak kalau akun sendiri, admin, akun tanpa password, atau punya hak di lokasi lain
CREATE OR REPLACE FUNCTION scanner.lock_managed_account(actor uuid, target uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'pg_temp' AS $$
DECLARE managed_site uuid := scanner.admin_site(actor);
BEGIN
    PERFORM 1 FROM scanner.users u
    WHERE u.id = target AND u.id <> actor
      AND EXISTS (SELECT FROM scanner.local_credentials c WHERE c.user_id = u.id)
      AND EXISTS (SELECT FROM scanner.access_grants g WHERE g.user_id = u.id)
      AND NOT EXISTS (SELECT FROM scanner.access_grants g WHERE g.user_id = u.id AND g.site_id <> managed_site)
      AND NOT EXISTS (SELECT FROM scanner.user_roles r WHERE r.user_id = u.id AND r.role_code = 'ADMIN')
    FOR UPDATE OF u;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'account cannot be managed' USING ERRCODE = 'P0002';
    END IF;
    RETURN managed_site;
END $$;

CREATE OR REPLACE FUNCTION scanner.create_account(
    actor uuid, new_id uuid, new_login text, new_name text, new_role text, new_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $$
DECLARE managed_site uuid := scanner.admin_site(actor);
BEGIN
    IF new_role IS NULL OR new_role NOT IN ('OPERATOR', 'SUPERVISOR') THEN
        RAISE EXCEPTION 'role not allowed' USING ERRCODE = '42501';
    END IF;
    IF new_login IS NULL OR new_login !~ '^[a-z0-9._-]{3,40}$' THEN
        RAISE EXCEPTION 'invalid username' USING ERRCODE = '23514';
    END IF;
    INSERT INTO scanner.users (id, login_key, display_name) VALUES (new_id, new_login, new_name);
    INSERT INTO scanner.local_credentials (user_id, password_hash) VALUES (new_id, new_hash);
    INSERT INTO scanner.user_roles (user_id, role_code, assigned_by) VALUES (new_id, new_role, actor);
    INSERT INTO scanner.access_grants (id, user_id, role_code, site_id, granted_by)
    VALUES (gen_random_uuid(), new_id, new_role, managed_site, actor);
    INSERT INTO scanner.audit_events (id, actor_user_id, site_id, resource_type, event_type, resource_id, request_id, changes)
    VALUES (gen_random_uuid(), actor, managed_site, 'user', 'ACCOUNT_CREATED', new_id, gen_random_uuid(),
            jsonb_build_object('login', new_login, 'role', new_role));
END $$;

-- security_version naik, jadi semua sesi login akun itu langsung berakhir
CREATE OR REPLACE FUNCTION scanner.set_account_active(actor uuid, target uuid, active boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $$
DECLARE managed_site uuid := scanner.lock_managed_account(actor, target);
BEGIN
    UPDATE scanner.users SET
        status = CASE WHEN active THEN 'ACTIVE' ELSE 'DISABLED' END,
        disabled_at = CASE WHEN active THEN NULL ELSE statement_timestamp() END,
        security_version = security_version + 1,
        updated_at = statement_timestamp()
    WHERE id = target AND status <> CASE WHEN active THEN 'ACTIVE' ELSE 'DISABLED' END;
    IF FOUND THEN
        INSERT INTO scanner.audit_events (id, actor_user_id, site_id, resource_type, event_type, resource_id, request_id)
        VALUES (gen_random_uuid(), actor, managed_site, 'user',
                CASE WHEN active THEN 'ACCOUNT_ENABLED' ELSE 'ACCOUNT_DISABLED' END, target, gen_random_uuid());
    END IF;
END $$;

CREATE OR REPLACE FUNCTION scanner.reset_account_password(actor uuid, target uuid, new_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'pg_temp' AS $$
DECLARE managed_site uuid := scanner.lock_managed_account(actor, target);
BEGIN
    UPDATE scanner.local_credentials SET password_hash = new_hash, changed_at = statement_timestamp()
    WHERE user_id = target;
    UPDATE scanner.users SET security_version = security_version + 1, updated_at = statement_timestamp()
    WHERE id = target;
    INSERT INTO scanner.audit_events (id, actor_user_id, site_id, resource_type, event_type, resource_id, request_id)
    VALUES (gen_random_uuid(), actor, managed_site, 'user', 'ACCOUNT_PASSWORD_RESET', target, gen_random_uuid());
END $$;

REVOKE ALL ON FUNCTION scanner.admin_site(uuid), scanner.lock_managed_account(uuid, uuid),
    scanner.create_account(uuid, uuid, text, text, text, text),
    scanner.set_account_active(uuid, uuid, boolean),
    scanner.reset_account_password(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION scanner.create_account(uuid, uuid, text, text, text, text),
    scanner.set_account_active(uuid, uuid, boolean),
    scanner.reset_account_password(uuid, uuid, text) TO scanner_runtime;
COMMIT;
