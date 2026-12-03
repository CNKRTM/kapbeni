-- Apple ile giriş (v1.60): users.apple_id = „sub“ aus dem Apple-id_token (stabil je Team).
-- Ein Apple-Konto gehört höchstens zu einem Kap-Beni-Konto (partiell eindeutig wie google_id).
ALTER TABLE users ADD COLUMN IF NOT EXISTS apple_id varchar(255);
CREATE UNIQUE INDEX IF NOT EXISTS users_apple_id_key ON users (apple_id) WHERE apple_id IS NOT NULL;
