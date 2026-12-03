-- Google ile giriş (v1.59): ein Google-Konto (sub) gehört höchstens zu einem Kap-Beni-Konto.
-- Partiell, damit beliebig viele Konten ohne Google-Verknüpfung (NULL) bestehen bleiben.
-- Stand 03.12.2026: 0 Konten mit google_id, also keine Dubletten.
CREATE UNIQUE INDEX IF NOT EXISTS users_google_id_key ON users (google_id) WHERE google_id IS NOT NULL;
