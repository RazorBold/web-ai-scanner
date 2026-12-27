-- Akun pemilik scan otomatis dari CCTV. Hanya menambah baris; aman dijalankan ulang.
-- Tanpa password, jadi tidak bisa dipakai login, dan haknya hanya di gate CCTV.
BEGIN;
SET LOCAL search_path = scanner;

INSERT INTO users (id, login_key, display_name)
SELECT gen_random_uuid(), 'cctv', 'Gate CCTV'
WHERE NOT EXISTS (SELECT FROM users WHERE login_key = 'cctv');

INSERT INTO user_roles (user_id, role_code)
SELECT u.id, 'OPERATOR' FROM users u
WHERE u.login_key = 'cctv' AND NOT EXISTS (SELECT FROM user_roles r WHERE r.user_id = u.id);

INSERT INTO access_grants (id, user_id, role_code, site_id, gate_id)
SELECT gen_random_uuid(), u.id, 'OPERATOR', g.site_id, g.id
FROM users u JOIN gates g ON g.name = 'Gate CCTV lane'
WHERE u.login_key = 'cctv' AND NOT EXISTS (SELECT FROM access_grants a WHERE a.user_id = u.id);
COMMIT;
