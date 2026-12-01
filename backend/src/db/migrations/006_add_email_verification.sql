-- ============================================================
-- 006_add_email_verification.sql
-- Adds email_verified_at to users and creates the
-- email_verifications table for single-use expiring tokens.
-- ============================================================

ALTER TABLE users
  ADD COLUMN email_verified_at DATETIME NULL AFTER status;

CREATE TABLE IF NOT EXISTS email_verifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  token_hash VARCHAR(255) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_email_verif_token (token_hash),
  INDEX idx_email_verif_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
