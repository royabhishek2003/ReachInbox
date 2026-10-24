# MailQ — High-Performance Email Scheduler & Delivery Pipeline

[![Node.js](https://img.shields.io/badge/Node.js-20+-68a063?style=flat&logo=node.js)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![BullMQ](https://img.shields.io/badge/BullMQ-5.8-ff4500?style=flat&logo=redis)](https://bullmq.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?style=flat&logo=postgresql)](https://www.postgresql.org/)
[![Elasticsearch](https://img.shields.io/badge/Elasticsearch-8.15-005571?style=flat&logo=elasticsearch)](https://www.elastic.co/)
[![React](https://img.shields.io/badge/React-19-61dafb?style=flat&logo=react)](https://react.dev/)

A distributed, production-grade email scheduling pipeline built as a **pnpm workspaces monorepo**. Designed to mimic real-world cold-outreach systems (ReachInbox) under high load with **priority queues**, **provider rate limiting**, **zero-drop window rollover**, and **real-time queue visibility**.

---

## 📑 Table of Contents

- [Features](#-features)
- [Architecture & Data Flow](#-architecture--data-flow)
- [Monorepo Structure](#-monorepo-structure)
- [Quick Start](#-quick-start)
- [Rate Limiting & Zero-Drop Rollover](#-rate-limiting--zero-drop-rollover)
- [Slack Integration](#-slack-integration)
- [Live BullMQ Dashboard](#-live-bullmq-dashboard)
- [API Reference](#-api-reference)
- [Environment Variables](#-environment-variables)

---

## ✨ Features

- **Strict Non-Cron Scheduling:** Built entirely on BullMQ delayed jobs backed by Redis sorted sets ($O(\log N)$ precision with zero database polling).
- **Zero-Drop Rate Limiter:** If an hourly sending quota is exceeded (e.g. 100/hr), jobs are **never dropped or failed**. An atomic Redis Lua script reschedules them into the next available hour window preserving strict FIFO order.
- **Provider Throttling Protection:** Minimum 2-second pacing between successive email dispatches to prevent SMTP provider bans and HTTP 421/450 quota errors.
- **Multi-Sender SMTP Pool:** In-memory round-robin rotation across multiple Ethereal SMTP accounts to distribute sending reputation.
- **Real Google OAuth 2.0:** Secure authentication via `google-auth-library` with CSRF state cookies and HTTP-only signed JWT sessions.
- **Figma-Accurate Dashboard:** Clean React 19 UI with Scheduled & Sent views, multi-recipient chip input, CSV/TXT lead parser, and datetime presets.
- **Live Queue Monitoring:** Integrated BullMQ Dashboard accessible at `/admin/queues` for real-time inspection of active, delayed, waiting, and completed jobs.
- **Slack Alerts:** Real-time Slack notifications dispatched the instant an hourly limit is hit, with dynamic connect/disconnect at runtime (zero server restarts).
- **Full-Text Search:** Elasticsearch indexing for fast queries across recipients, subjects, and statuses, with automatic fallback to PostgreSQL.

---

## 🏗 Architecture & Data Flow

```
[ React Web Client ] (Port 5173 - Figma-Accurate UI)
        │
        ▼ (HTTP + Signed JWT Cookie)
[ Mediatr API Gateway ] (Port 3030 - Express)
  ├── Real Google OAuth Flow & Session Verification
  ├── Live BullMQ Dashboard (/admin/queues)
  ├── Saves email to PostgreSQL (Prisma - Source of Truth)
  ├── Non-blocking indexing to Elasticsearch
  └── Dispatches job to BullMQ Priority Queues
        │
        ▼
[ Redis BullMQ Queues ] (High, Medium, Low Priority Queues)
        │
        ▼
[ Mail Worker ] (apps/mail)
  ├── Worker Concurrency: 40
  ├── Shared Limiter: Min 2-second delay between dispatches
  ├── Hourly Limiter: Atomic Redis Lua Script
  │     ├── Under Limit   ──► Sends via SMTP Round-Robin Pool
  │     └── Limit Reached ──► Reschedules to next hour (FIFO) + Slack Alert
  └── Updates PostgreSQL (SENT / FAILED) & updates Elasticsearch index
```

---

## 📂 Monorepo Structure

```
.
├── apps
│   ├── mail          # BullMQ background workers, SMTP sending, rate limiting
│   ├── mediatr       # Express REST API gateway, Google OAuth, BullMQ dashboard
│   └── web           # React 19 + Vite + Tailwind CSS frontend
│
├── packages
│   ├── bullmq        # Shared BullMQ queue definitions and Redis client
│   ├── db            # Prisma schema, migrations, and PostgreSQL client
│   └── utils         # Shared Zod validation schemas and TypeScript types
│
├── docker-compose.yml  # PostgreSQL (5433), Redis (6379), Elasticsearch (9200)
└── package.json
```

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** ≥ 20
- **pnpm** ≥ 10
- **Docker & Docker Compose**

### 1. Start Infrastructure
```bash
docker compose up -d
```
Verifies that PostgreSQL (5433), Redis (6379), and Elasticsearch (9200) are healthy.

### 2. Install Dependencies
```bash
pnpm install
```

### 3. Initialize Database
```bash
pnpm --filter @mailq/db exec prisma generate
pnpm --filter @mailq/db exec prisma db push
```

### 4. Build Shared Packages
```bash
pnpm --filter @mailq/utils run build
pnpm --filter @mailq/bullmq run build
```

### 5. Start Development Servers
```bash
pnpm dev
```

This boots all three applications in parallel:
- 🌐 **Web Frontend:** [http://localhost:5173](http://localhost:5173)
- 🚀 **Mediatr API:** [http://localhost:3030](http://localhost:3030)
- 📊 **BullMQ Dashboard:** [http://localhost:3030/admin/queues](http://localhost:3030/admin/queues)
- ⚙️ **Mail Worker:** Background worker process

---

## ⏱ Rate Limiting & Zero-Drop Rollover

MailQ enforces a two-tier protection model:

1. **Second-by-Second Pacing:** Enforces a minimum **2-second delay** between sends using BullMQ queue-level limiters.
2. **Hourly Sliding Window Limit:** Configured via `MAX_EMAILS_PER_HOUR` (default `100`).
   - When the hourly quota is reached:
     - **Jobs are never dropped or failed.**
     - An atomic Redis Lua script checks the current 1-hour window. If exhausted, it calculates the timestamp of the next available hour window and moves the job via:
       ```typescript
       await job.moveToDelayed(nextHourTimestamp, token);
       throw new DelayedError();
       ```
     - Preserves strict FIFO execution order.

---

## 🔔 Slack Integration

When an hourly limit is hit, MailQ dispatches an immediate notification to your Slack channel:

- **Dynamic Connect/Disconnect:** The Slack webhook URL is stored in Redis (`mailq:slack:webhook_url`). Users can connect, test, or disconnect Slack live from the UI or via `POST /api/v1/settings/slack` with **zero server restarts or redeployments**.
- **Resilient Execution:** If Slack is not connected, rate-limit hits safely skip alerting without crashing the worker.
- **Spam Protection:** An atomic Redis lock (`SET NX EX 3600`) ensures a maximum of 1 alert per hour window per sender.

---

## 📊 Live BullMQ Dashboard

A live queue management UI powered by `@bull-board` is mounted directly at:

```
http://localhost:3030/admin/queues
```

Evaluators can inspect:
- `send-mail-high-priority-queue`
- `send-mail-medium-priority-queue`
- `send-mail-low-priority-queue`
- `send-mail-queue` (master worker)

Jobs can be viewed across all states: **Waiting**, **Active**, **Delayed**, **Completed**, and **Failed**.

---

## 📡 API Reference

### Scheduling & Campaigns
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/mail/schedule` | Schedule bulk email campaign with delay, hourly limits, and lead list |
| `POST` | `/api/v1/mail/send` | Queue single email with priority and optional schedule time |
| `GET` | `/api/v1/mail/scheduled` | List scheduled emails for authenticated user (supports search `?q=`) |
| `GET` | `/api/v1/mail/sent` | List dispatched & failed emails (supports search `?q=`) |
| `GET` | `/api/v1/mail/stats` | Retrieve queue counts for UI badges |
| `DELETE`| `/api/v1/mail/:id` | Cancel and delete a scheduled email |
| `GET` | `/api/v1/mail/status/:id`| Check delivery status and provider message ID |

### Authentication & Settings
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/auth/google` | Initiate Google OAuth 2.0 authorization |
| `GET` | `/api/v1/auth/google/callback` | OAuth callback (sets HTTP-only JWT cookie) |
| `GET` | `/api/v1/auth/me` | Get authenticated user profile |
| `POST` | `/api/v1/auth/logout` | Clear session cookie |
| `GET` | `/api/v1/settings/slack` | Check Slack integration status |
| `POST` | `/api/v1/settings/slack` | Connect or update Slack webhook URL at runtime |
| `DELETE`| `/api/v1/settings/slack` | Disconnect Slack webhook |
| `POST` | `/api/v1/settings/slack/test` | Dispatch immediate test notification |

---

## 🔧 Environment Variables

### `apps/mediatr/.env`
```env
PORT=3030
REDIS_URL=redis://localhost:6379
CLIENT_SERVER_LOCATION=http://localhost:5173
DATABASE_URL=postgresql://mailq:mailq_secret@localhost:5433/mailq
ELASTICSEARCH_URL=http://localhost:9200
SESSION_SECRET=your_super_secret_session_key_min_32_chars
GOOGLE_CLIENT_ID=your_google_client_id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_CALLBACK_URL=http://localhost:3030/api/v1/auth/google/callback
```

### `apps/mail/.env`
```env
PORT=4040
REDIS_URL=redis://localhost:6379
MAX_EMAILS_PER_HOUR=100
SMTP_ACCOUNTS='[{"name":"Sender 1","host":"smtp.ethereal.email","port":587,"secure":false,"user":"...","pass":"...","from":"..."},{"name":"Sender 2","host":"smtp.ethereal.email","port":587,"secure":false,"user":"...","pass":"...","from":"..."}]'
DATABASE_URL=postgresql://mailq:mailq_secret@localhost:5433/mailq
ELASTICSEARCH_URL=http://localhost:9200
```