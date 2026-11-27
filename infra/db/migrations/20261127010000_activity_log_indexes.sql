-- migrate:up
-- Log aktivitas (Pengaturan > Log aktivitas) membaca audit_log dan operator_session per rentang waktu,
-- dan worker menghapus log login/logout/login gagal lebih dari 90 hari tiap jam.
CREATE INDEX audit_log_ts_idx ON audit_log (ts DESC);
CREATE INDEX audit_log_auth_ts_idx ON audit_log (ts) WHERE action IN ('login', 'logout', 'login_failed');
CREATE INDEX operator_session_login_idx ON operator_session (login_at DESC);
CREATE INDEX operator_session_logout_idx ON operator_session (logout_at DESC) WHERE logout_at IS NOT NULL;

-- migrate:down
DROP INDEX operator_session_logout_idx;
DROP INDEX operator_session_login_idx;
DROP INDEX audit_log_auth_ts_idx;
DROP INDEX audit_log_ts_idx;
