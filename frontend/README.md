# Frontend — Notification & Reminder System

React 19 + Vite + Tailwind CSS v4 client and superadmin interface for managing deadline reminders, client contacts, notification history, and channel diagnostics.

---

## Scripts

```bash
npm install      # Install dependencies
npm run dev      # Start Vite dev server on http://localhost:5173 (proxies /api -> localhost:5000)
npm run build    # Build production bundle into dist/
npm run lint     # Run oxlint across src/
```

---

## Routes & Pages

| Route | Component | Description |
| :--- | :--- | :--- |
| `/dashboard` | `ClientDashboard.jsx` | Summary KPIs and upcoming reminder preview |
| `/reminders` | `MyReminders.jsx` | Filterable reminders table, inline create/edit (`ReminderForm.jsx`), snooze, complete, disable/enable, inline custom category creation |
| `/clients` | `Clients.jsx` | CRUD management for external client contacts |
| `/history` | `ClientHistory.jsx` | Searchable Push / Email / SMS audit delivery logs |
| `/account` | `AccountRegistration.jsx` | Login, registration, password reset, profile/timezone editing, and device Web Push opt-in (`public/sw.js`) |
| `/admin/*` | `AdminLayout.jsx` + `admin/*` | Superadmin console: platform metrics, account Email/SMS channel toggles, system logs, and channel connection diagnostics + test sends |

---

## Web Push Note

Device Web Push registration uses [public/sw.js](public/sw.js) and [src/utils/pushHelper.js](src/utils/pushHelper.js). It works on `http://localhost` during development and requires HTTPS in production.
