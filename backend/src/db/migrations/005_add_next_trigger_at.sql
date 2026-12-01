-- ============================================================
-- 005_add_next_trigger_at.sql
-- Adds UTC indexed next_trigger_at DATETIME to reminders so the
-- scheduler queries exact due reminders via pure SQL range scan
-- without per-row JS timezone filtering.
-- ============================================================

ALTER TABLE reminders
  ADD COLUMN next_trigger_at DATETIME NULL AFTER next_reminder_date;

ALTER TABLE reminders
  ADD INDEX idx_reminders_trigger (status, next_trigger_at);
