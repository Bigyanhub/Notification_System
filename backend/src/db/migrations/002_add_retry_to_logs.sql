-- ============================================================
-- 002_add_retry_to_logs.sql
-- Adds attempt_count and next_retry_at to notification_logs
-- for exponential backoff retry scheduling.
-- ============================================================

ALTER TABLE notification_logs
  ADD COLUMN attempt_count INT NOT NULL DEFAULT 1,
  ADD COLUMN next_retry_at DATETIME NULL;

ALTER TABLE notification_logs
  ADD INDEX idx_logs_retry (status, next_retry_at);
