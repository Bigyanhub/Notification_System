# 🔔 Notification System

A full-stack notification and reminder platform that lets users manage personal reminders and send business notifications to clients across multiple channels.

## What It Does

### Personal Reminders
- Create and manage reminders with custom schedules
- Set frequency, deadlines, and appearance timing
- Get notified exactly when and how you want

### Business Notifications (Services)
- Create a service and add your clients
- Send periodic notifications on your own schedule
- Manage client lists and notification preferences

### Multi-Channel Delivery
- **Email** — for any user, on or off the platform
- **SMS** — text message notifications via SMS gateway
- **WhatsApp** — direct messages via WhatsApp API
- **In-App (Firebase)** — push notifications for users on the platform

The delivery channel is determined automatically based on whether the recipient is a registered user or an external client.

## Tech Stack

| Layer | Tech |
|-------|------|
| Frontend | React, Vite |
| Backend | Node.js, Express |
| Notifications | Email (SMTP), SMS, WhatsApp API, Firebase Cloud Messaging |
