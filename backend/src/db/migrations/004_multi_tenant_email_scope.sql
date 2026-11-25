-- ============================================================
-- 004_multi_tenant_email_scope.sql
-- Scopes user email uniqueness by account ownership so multiple
-- business owners can add the same client email independently,
-- while keeping primary owner emails globally unique.
-- ============================================================

ALTER TABLE users DROP INDEX email;

ALTER TABLE users
  ADD COLUMN scope_account_id INT GENERATED ALWAYS AS (COALESCE(account_id, 0)) VIRTUAL;

ALTER TABLE users
  ADD UNIQUE INDEX uk_users_scope_email (scope_account_id, email);

ALTER TABLE users
  ADD INDEX idx_users_email (email);
