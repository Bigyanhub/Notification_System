-- Standard preset categories for the Notification & Reminder System

INSERT INTO categories (user_id, name, icon, is_system)
SELECT NULL, 'Vehicle Tax / Bluebook', 'car', TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM categories WHERE name = 'Vehicle Tax / Bluebook' AND is_system = TRUE
);

INSERT INTO categories (user_id, name, icon, is_system)
SELECT NULL, 'Insurance', 'shield', TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM categories WHERE name = 'Insurance' AND is_system = TRUE
);

INSERT INTO categories (user_id, name, icon, is_system)
SELECT NULL, 'Utility Bills', 'file-text', TRUE
WHERE NOT EXISTS (
    SELECT 1 FROM categories WHERE name = 'Utility Bills' AND is_system = TRUE
);
