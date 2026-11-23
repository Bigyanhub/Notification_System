# Notification & Reminder System — Backend

## 1. What This Backend Is
This backend powers a multi-channel Notification & Reminder System. Users register an account and configure services requiring periodic attention (for example, vehicle bluebook renewals, insurance expiries, or utility bill deadlines). A single account can manage multiple services. Push notification is the default delivery channel, while Email and SMS delivery channels can be enabled per account by an administrator. Reminders become active a configurable number of days prior to a deadline and repeat at defined intervals until acknowledged or stopped by the user.

---

## 2. Tech Stack & The "NO ORM" Rule

- **Runtime & Language:** Node.js (v22+) with ES Modules (`"type": "module"` in `package.json`).
- **Framework:** Express 5.
- **Database:** MySQL 8 running locally on Ubuntu 24.04 during development.
- **Frontend Integration:** React (runs separately from the `frontend/` folder).

> ### ⚠️ HARD RULE: NO ORMs Allowed
> **Do not install or use Prisma, Sequelize, TypeORM, Mongoose, Objection, or any other ORM/ODM.**
> 
> All database access is handled directly through the **`mysql2`** driver using **raw SQL** and **parameterized queries (`?` placeholders)**.
> - **Why?** Writing raw SQL ensures complete control, prevents hidden ORM query overhead, teaches real SQL fundamentals, and ensures transparent database behavior.
> - **Import Syntax Rule:** Always use ES module `import` syntax (e.g. `import express from 'express';`). Never use CommonJS `require()`.

---

## 3. Prerequisites

Before setting up the project, make sure your machine has:
1. **Node.js**: v20+ or v22 LTS (`node -v`)
2. **npm**: v10+ (`npm -v`)
3. **MySQL Server 8.0+**: Installed and running locally (`sudo systemctl status mysql`)

---

## 4. First-Time Setup (Step-by-Step)

Follow these steps sequentially to set up the backend on a fresh environment:

### Step 1: Clone the repository & enter the backend directory
```bash
git clone <repository-url>
cd Notification_System/backend
```

### Step 2: Install dependencies
```bash
npm install
```

### Step 3: Configure environment variables
Create your local `.env` file from the example template:
```bash
cp .env.example .env
```
Open `.env` in your text editor and fill in your database credentials and secrets:
- Set `DB_USER=reminder_app`
- Set `DB_PASSWORD` to your chosen database user password
- Set `JWT_SECRET` to a long, secure random string (e.g. generated via `openssl rand -hex 32`)

### Step 4: Create the MySQL database and user
Open your MySQL shell as root:
```bash
sudo mysql
```
*(or `mysql -u root -p` if you have configured a MySQL root password)*

Execute these exact SQL commands:
```sql
CREATE DATABASE reminder_app CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'reminder_app'@'localhost' IDENTIFIED BY 'choose-a-password';
GRANT ALL PRIVILEGES ON reminder_app.* TO 'reminder_app'@'localhost';
FLUSH PRIVILEGES;
EXIT;
```
> **Note:** Replace `'choose-a-password'` with the actual password you placed in `.env` under `DB_PASSWORD`.

---

## 5. How to Run

- **Development mode (with auto-restart on code changes via nodemon):**
  ```bash
  npm run dev
  ```
- **Standard / production start:**
  ```bash
  npm start
  ```
- **Verify server status:**
  Open your browser or run curl:
  ```bash
  curl http://localhost:5000/api/health
  ```
  Expected JSON output: `{"status":"ok","service":"notification-system-api",...}`

---

## 6. Installed Packages

| Package | Purpose / Why We Use It |
| :--- | :--- |
| **`express`** (v5) | Minimalist web application framework for HTTP routing, handling requests, and middleware composition. |
| **`mysql2`** | High-performance MySQL database driver supporting connection pooling, promises (`mysql2/promise`), and prepared statements with parameterized queries. |
| **`bcrypt`** | Industry-standard password hashing algorithm using salt rounds so passwords are never stored in plain text. |
| **`jsonwebtoken`** | Signs and verifies stateless JSON Web Tokens (JWTs) for user session authentication and protected endpoints. |
| **`zod`** | Schema declaration and data validation library used to validate incoming HTTP request payloads (`req.body`, `req.query`, `req.params`). |
| **`cors`** | Enables Cross-Origin Resource Sharing so the React frontend running on `http://localhost:5173` can communicate with this API. |
| **`helmet`** | Sets sensible HTTP security headers to protect the Express application against common web vulnerabilities (XSS, clickjacking, MIME sniffing, etc.). |
| **`express-rate-limit`** | Rate limiting middleware to prevent brute-force attacks and abuse against authentication and sensitive endpoints. |
| **`morgan`** | HTTP request logger middleware for logging incoming requests, HTTP methods, status codes, and response times in development. |
| **`dotenv`** | Loads configuration variables from `.env` into `process.env`. |
| **`nodemon`** *(dev dependency)* | Monitors project files and automatically restarts the Node server upon saving changes. |

---

## 7. Packages Planned for Later

These libraries are not installed yet and will be added as upcoming milestones require them:

- **`node-cron`**: Background task scheduler running inside the Node process. It will periodically run jobs (e.g. every minute or hour) to find reminders that have reached their trigger threshold and dispatch notifications.
- **`nodemailer`**: SMTP client for sending transactional reminder emails when email notifications are activated for an account by an admin.
- **`luxon`**: Robust date, time, and timezone management library. Critical for comparing user deadline dates, calculating reminder trigger windows, and handling timezone conversions without native Date quirks.
- **`rrule`**: Recurrence rule calculation library (RFC 5545). Planned only if reminder schedules become more complex than simple repeating intervals (e.g. "every N days/months/years").
- **`web-push`**: Handles the Web Push Protocol to send push notifications directly to browser Service Workers (push is the default delivery channel for this application).
- **SMS Gateway (No npm package needed)**: SMS reminders will be dispatched via direct HTTP `fetch` calls to a telecommunication SMS gateway API (e.g., Sparrow SMS, Twilio, or local gateway).
- **Mobile Push (Future)**: If a native mobile application is introduced in the future, push delivery will integrate with Firebase Cloud Messaging (FCM).

---

## 8. Rules to Remember (Do Not Forget!)

1. **Parameterized Queries Only (`?` placeholders)**:
   - **NEVER** write: `db.query(`SELECT * FROM users WHERE email = '${email}'`);` (This causes severe SQL Injection vulnerabilities!)
   - **ALWAYS** write: `db.execute('SELECT * FROM users WHERE email = ?', [email]);`
2. **Store All Datetimes in UTC**:
   - Store all deadlines and reminder timestamps in UTC in the database (using `DATETIME` or `TIMESTAMP` in UTC). Convert to the user's local timezone only when presenting in the frontend.
3. **Never Commit `.env`**:
   - The `.env` file contains secret keys and database passwords. It is ignored by Git in `.gitignore`. Only `.env.example` belongs in version control.
4. **Never Edit a Migration After It Has Run**:
   - In production and collaborative workflows, once a SQL migration script has been applied, do not alter its contents. Always create a new sequential migration script to add, remove, or modify columns.
5. **Store Only Hashed Passwords**:
   - Always hash passwords using `bcrypt.hash(password, saltRounds)` before persisting them into the database. Never store, log, or transmit plaintext passwords.
6. **ES Modules Only**:
   - Use `import ... from '...'` and `export default` / `export const`. Never use `require()` or `module.exports`.

---

## 9. MySQL Cheat Sheet (For Developers Coming From MongoDB)

If you are accustomed to MongoDB and Mongoose, this quick comparison table bridges the mental model to MySQL:

| MongoDB Concept | MySQL Equivalent | What It Means |
| :--- | :--- | :--- |
| **Database** | **Database / Schema** | A container holding your application's data. |
| **Collection** | **Table** | A structured grid with defined columns and data types. |
| **Document** | **Row (Record)** | A single record inside a table. |
| **Field** | **Column** | An individual attribute with a fixed type (e.g., `VARCHAR(255)`, `INT`, `DATETIME`). |
| **`_id` (ObjectId)** | **Primary Key (`id`)** | A unique identifier, typically an auto-incrementing integer (`INT AUTO_INCREMENT PRIMARY KEY`) or a UUID. |
| **Embedded Document / Array** | **Separate Table + Foreign Key** | Instead of nesting arrays/objects inside a single document, related data lives in its own table with a `FOREIGN KEY (user_id) REFERENCES users(id)` relation. |
| **`populate()`** | **`JOIN`** (`INNER JOIN`, `LEFT JOIN`) | Querying related data across multiple tables in a single SQL query instead of performing multiple document lookups. |
| **Schemaless / Flexible** | **Strict Schema** | Tables require predefined columns, types, nullability rules, and constraints before data can be inserted. |

### Common Query Syntax Comparison

| Operation | MongoDB (Mongoose) | MySQL (Raw SQL with `mysql2`) |
| :--- | :--- | :--- |
| **Find by ID** | `User.findById(id)` | `SELECT * FROM users WHERE id = ?;` |
| **Filter condition** | `Service.find({ status: 'active' })` | `SELECT * FROM services WHERE status = ?;` |
| **Insert record** | `User.create({ email, password })` | `INSERT INTO users (email, password_hash) VALUES (?, ?);` |
| **Update record** | `User.updateOne({ _id: id }, { name })` | `UPDATE users SET name = ? WHERE id = ?;` |
| **Delete record** | `User.deleteOne({ _id: id })` | `DELETE FROM users WHERE id = ?;` |
| **Join related data** | `Reminder.find().populate('serviceId')` | `SELECT r.*, s.name AS service_name FROM reminders r JOIN services s ON r.service_id = s.id;` |

---

## 10. Folder Structure *(Planned, created in the next step)*

The planned structure for `backend/src/` will look like this:

```
backend/
├── .env                  # Local secret configuration (git-ignored)
├── .env.example          # Template environment configuration
├── .gitignore            # Ignores node_modules, .env, *.log
├── package.json          # Project metadata and dependencies
├── README.md             # Backend reference documentation
└── src/
    ├── config/           # Database connection pool setup (db.js) & environment loader
    ├── controllers/      # Request handlers (auth, services, reminders)
    ├── db/               # Raw SQL migrations and seed scripts
    │   └── migrations/   # Plain .sql migration files executed sequentially
    ├── middleware/       # Authentication guard, error handler, rate limiter, validators
    ├── routes/           # Express router endpoints
    ├── services/         # Business logic & notification delivery dispatchers
    ├── utils/            # Helper utilities and date formatting
    └── server.js         # Express app initialization and server listening
```

---

## 11. Next Steps

1. **Folder Structure & Health Check**: Initialize configuration files (MySQL connection pool using `mysql2/promise`) and confirm the `/api/health` endpoint connects to the database.
2. **Plain-SQL Migrations & Starter Tables**: Create migration scripts and establish the three initial tables:
   - `users` (or `accounts`): user credentials, role, notification channel permissions (email_enabled, sms_enabled).
   - `services`: registered tracking services (name, deadline_date, recurrence_interval, user_id).
   - `reminders`: scheduled reminder instances, trigger days before deadline, status (pending, sent, stopped).
3. **Authentication**: Implement user registration, login, password hashing with `bcrypt`, input validation with `zod`, and JWT authentication middleware.
4. **Services CRUD**: Implement API endpoints to list, create, update, and delete reminder-enabled services.
5. **Reminder Scheduler**: Build the background worker using `node-cron` to periodically query due reminders.
6. **Notification Channels**: Implement Web Push (default), followed by Email (`nodemailer`) and SMS integration.
