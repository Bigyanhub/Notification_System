-- ============================================================
-- 001_initial_schema.sql
-- Creates the 5 core tables for the Notification & Reminder System
-- ============================================================

-- 1. USERS & ACCOUNTS
CREATE TABLE IF NOT EXISTS users (
    id INT AUTO_INCREMENT PRIMARY KEY,
    account_id INT NULL,                      -- Self-reference: NULL for primary owners, points to owner for clients
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    phone VARCHAR(30) NULL,
    password_hash VARCHAR(255) NULL,          -- NULL for uninvited contact clients
    role ENUM('superadmin', 'user') NOT NULL DEFAULT 'user',
    status ENUM('active', 'contact', 'invited', 'suspended') NOT NULL DEFAULT 'active',
    is_email_channel_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    is_sms_channel_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    timezone VARCHAR(50) NOT NULL DEFAULT 'Asia/Kathmandu',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY (account_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_users_account_id (account_id),
    INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. CATEGORIES (System Presets + Custom)
CREATE TABLE IF NOT EXISTS categories (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NULL,                         -- NULL for system presets; set for custom user categories
    name VARCHAR(100) NOT NULL,
    icon VARCHAR(50) NULL,
    is_system BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_categories_user (user_id, is_system)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. REMINDERS (The Core Entity)
CREATE TABLE IF NOT EXISTS reminders (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,                     -- The account owner who created and manages this reminder
    client_id INT NULL,                       -- Optional client contact receiving the reminder
    category_id INT NULL,                     -- Optional category tag
    title VARCHAR(255) NOT NULL,
    description TEXT NULL,
    deadline_date DATE NOT NULL,              -- Target due date
    preferred_time TIME NOT NULL DEFAULT '09:00:00', -- Dispatch time of day (local user preference)
    recurrence ENUM('none', 'daily', 'weekly', 'monthly', 'yearly') NOT NULL DEFAULT 'none',
    lead_days INT NOT NULL DEFAULT 7,         -- How many days before deadline to activate reminders
    re_remind_interval ENUM('none', 'daily', 'every_2_days', 'every_3_days', 'weekly') NOT NULL DEFAULT 'every_3_days',

    -- Channel Toggles for this specific reminder
    channel_push BOOLEAN NOT NULL DEFAULT TRUE,
    channel_email BOOLEAN NOT NULL DEFAULT FALSE,
    channel_sms BOOLEAN NOT NULL DEFAULT FALSE,
    notify_account_holder_copy BOOLEAN NOT NULL DEFAULT TRUE,
    auto_delete_on_complete BOOLEAN NOT NULL DEFAULT FALSE,

    -- State & Scheduler Caching
    status ENUM('scheduled', 'active', 'due_today', 'overdue', 'completed', 'disabled') NOT NULL DEFAULT 'scheduled',
    last_reminded_at DATETIME NULL,
    next_reminder_date DATE NULL,             -- Pre-computed date for lightning-fast cron indexing
    grace_reminders_sent INT NOT NULL DEFAULT 0,

    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,

    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (client_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL,
    INDEX idx_reminders_lookup (user_id, status),
    INDEX idx_reminders_cron (status, next_reminder_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. NOTIFICATION AUDIT LOGS
CREATE TABLE IF NOT EXISTS notification_logs (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    reminder_id INT NOT NULL,
    recipient_user_id INT NOT NULL,
    channel ENUM('push', 'email', 'sms') NOT NULL,
    status ENUM('pending', 'sent', 'failed') NOT NULL DEFAULT 'pending',
    error_message TEXT NULL,
    sent_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (reminder_id) REFERENCES reminders(id) ON DELETE CASCADE,
    FOREIGN KEY (recipient_user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_logs_reminder (reminder_id, sent_at),
    INDEX idx_logs_recipient (recipient_user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. WEB PUSH SUBSCRIPTIONS
CREATE TABLE IF NOT EXISTS push_subscriptions (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    endpoint TEXT NOT NULL,
    p256dh VARCHAR(255) NOT NULL,
    auth VARCHAR(255) NOT NULL,
    user_agent VARCHAR(255) NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    INDEX idx_push_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
