# MailQ — High-Performance Distributed Email Scheduler

[![Node.js](https://img.shields.io/badge/Node.js-20+-68a063?style=flat&logo=node.js)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![BullMQ](https://img.shields.io/badge/BullMQ-5.8-ff4500?style=flat&logo=redis)](https://bullmq.io/)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?style=flat&logo=postgresql)](https://www.postgresql.org/)
[![Elasticsearch](https://img.shields.io/badge/Elasticsearch-8.15-005571?style=flat&logo=elasticsearch)](https://www.elastic.co/)
[![React](https://img.shields.io/badge/React-19-61dafb?style=flat&logo=react)](https://react.dev/)

A production-ready, distributed email scheduling service built as a **pnpm workspaces monorepo**. Designed to mimic real-world cold-outreach systems (ReachInbox) under high load with **priority queues**, **provider rate limiting**, **zero-drop window rollover**, and **real-time queue visibility**.

---

## 📑 Table of Contents

1. [Features Implemented](#-features-implemented)
   - [Backend Features](#backend-features)
   - [Frontend Features](#frontend-features)
2. [Architecture Deep-Dive](#-architecture-deep-dive)
   - [How Scheduling Works](#1-how-scheduling-works-no-cron)
   - [How Persistence on Restart is Handled](#2-how-persistence-on-restart-is-handled)
   - [How Rate Limiting & Concurrency are Implemented](#3-how-rate-limiting--concurrency-are-implemented)
3. [Running the Application](#-running-the-application)
   - [Prerequisites](#prerequisites)
   - [Option A: Start Everything Together](#option-a-start-everything-together-recommended)
   - [Option B: Start Services Individually](#option-b-start-services-individually)
4. [Setting Up Ethereal Email & SMTP](#-setting-up-ethereal-email--smtp)
5. [Environment Variables Guide](#-environment-variables-guide)
6. [Live BullMQ Dashboard](#-live-bullmq-dashboard)
7. [Slack Alerts Integration](#-slack-alerts-integration)
8. [API Reference](#-api-reference)

---

## ✨ Features Implemented

### Backend Features
- ✅ **Strict Non-Cron Scheduling:** Built strictly on BullMQ delayed jobs backed by Redis sorted sets ($O(\log N)$ precision with zero database polling overhead).
- ✅ **Zero-Drop Hourly Rate Limiting:** Enforces hourly quotas (e.g. 100/hr) using an atomic Redis Lua script. Excess jobs are **never dropped or permanently failed**; they are automatically rolled over into the next available hour window preserving strict FIFO order.
- ✅ **Worker Concurrency & Pacing:** High-throughput worker concurrency (40 parallel jobs) paired with a minimum 2-second provider pacing delay to prevent SMTP throttling.
- ✅ **Server Restart Persistence & Idempotency:** PostgreSQL acts as the source of truth. A startup reconciliation service recovers un-acked or in-flight emails, while scheduled jobs remain intact in Redis.
- ✅ **Multi-Sender SMTP Pool:** In-memory round-robin rotation across multiple Ethereal accounts to distribute sending load.
- ✅ **Real Google OAuth 2.0:** Secure authentication flow using `google-auth-library` with CSRF state cookies and HTTP-only signed JWT sessions.
- ✅ **Live BullMQ Queue Visibility Dashboard:** Mounted at `/admin/queues` via `@bull-board` for real-time inspection of active, delayed, waiting, and completed queues.
- ✅ **Real-Time Slack Alerts:** Automated webhook notification posted the moment an hourly limit is hit, with dynamic connect/disconnect at runtime (zero server restarts).
- ✅ **Full-Text Search:** Elasticsearch index for querying recipients, subjects, and statuses, with automatic fallback to PostgreSQL.

### Frontend Features
- ✅ **Figma-Accurate UI:** Clean light theme matching the ReachInbox / Outbox Labs design spec using React 19, TypeScript, and Tailwind CSS.
- ✅ **Google Login Screen:** Google OAuth button with fallback email/password inputs.
- ✅ **Main Dashboard & Navigation:** Left sidebar with user profile dropdown, unread count badges for **Scheduled** and **Sent**, and quick-access monitoring links.
- ✅ **Compose & Bulk Scheduling Modal:**
  - Multi-recipient chip input with keyboard navigation (`Enter`, `,`, `Backspace`).
  - **CSV/TXT Lead Parser:** Drag-and-drop or upload email lists with automatic header detection (`email`, `recipient`) and duplicate deduplication.
  - Pacing controls: **Delay between emails** (seconds), **Hourly Limit**, and **Priority**.
  - Rich text formatting toolbar (Bold, Italic, Underline, Bullet/Numbered Lists, Alignments).
  - **Send Later Popover:** Quick presets (*Tomorrow morning 9:00 AM*, *Tomorrow afternoon 1:00 PM*, *Monday morning 9:00 AM*), custom `datetime-local` picker, or immediate send.
- ✅ **Scheduled Emails View:** Filterable table showing recipients, priority badges, scheduled timestamp, status tag, and a cancel action.
- ✅ **Sent Emails View:** Delivery history table displaying status badges (`Sent` / `Failed`), attempt count, and timestamps.
- ✅ **Email Detail Drawer:** Detailed view with recipient chips, rendered HTML body, delivery metadata, and direct Ethereal web inbox links.
- ✅ **Slack Alerts Settings Modal:** UI to connect, test, and disconnect Slack Incoming Webhooks at runtime.

---

## 🏗 Architecture Deep-Dive

```
[ React 19 Frontend ] (Port 5173 - Figma-Accurate UI)
        │
        ▼ (HTTP with credentials + Signed JWT Cookie)
[ Mediatr API Gateway ] (Port 3030 - Express)
  ├── Google OAuth 2.0 Verification & Session Cookie
  ├── Live BullMQ Dashboard (/admin/queues)
  ├── Saves email record to PostgreSQL (Prisma - Source of Truth)
  ├── Non-blocking background indexing to Elasticsearch
  └── Dispatches job to BullMQ Priority Queues
        │
        ▼
[ Redis BullMQ Queues ] (High, Medium, Low Priority Queues)
        │
        ▼
[ Mail Worker ] (apps/mail)
  ├── Worker Concurrency: 40 parallel jobs
  ├── Shared Limiter: Min 2-second delay between dispatches
  ├── Hourly Limiter: Atomic Redis Lua Script
  │     ├── Under Limit   ──► Sends via SMTP Round-Robin Pool
  │     └── Limit Reached ──► Reschedules to next hour (FIFO) + Slack Alert
  └── Updates PostgreSQL (SENT / FAILED) & updates Elasticsearch index
```

### 1. How Scheduling Works (No Cron)
- **Why no cron?** Cron jobs poll the database on fixed intervals (e.g. every 60s), causing database spikes, drift, and missed executions.
- **BullMQ Delayed Jobs:** When an email is scheduled for $T$, BullMQ adds the job to a Redis Sorted Set (`ZSET`) where the score is the target Unix timestamp. Redis internally tracks the minimum timestamp; the worker sleeps until that timestamp expires and then instantly moves the job to the active queue with $O(\log N)$ efficiency and **zero database polling**.
- **Priority Queues:** Emails are initially routed into `send-mail-high-priority-queue`, `send-mail-medium-priority-queue`, or `send-mail-low-priority-queue` based on user selection, and then safely handed off to the master sending queue.

### 2. How Persistence on Restart is Handled
- **Dual-Layer Persistence:**
  - **PostgreSQL** is the source of truth (`prisma/schema.prisma`), storing every email with statuses: `SCHEDULED`, `SENDING`, `SENT`, `RETRYING`, `FAILED`, and `UNKNOWN`.
  - **Redis AOF (Append-Only File)** persists BullMQ delayed and waiting jobs across server or container reboots.
- **Startup Reconciliation:** When `apps/mail` starts up:
  - It checks PostgreSQL for any emails stuck in `SENDING` status during an abrupt server crash and marks them as `UNKNOWN` to prevent blind duplicate sending.
  - It cross-references pending `SCHEDULED` emails in the database with Redis queue IDs; if a job was dropped before reaching Redis, it automatically re-queues it.
- **Idempotency:** Each job payload carries a unique database `emailId`. Before sending, the worker verifies that the email is not already marked `SENT` in the database.

### 3. How Rate Limiting & Concurrency are Implemented
- **Concurrency (40 Workers):** The send worker runs with a concurrency level of `40`, allowing multiple jobs to process in parallel while remaining thread-safe.
- **Provider Throttling Pacing (2s Delay):** The send queue enforces a shared rate limit of `1 email per 2000ms` via BullMQ's built-in `limiter` option to mimic realistic SMTP provider throttles and avoid IP bans.
- **Hourly Sliding Window Limit:** Configured via `MAX_EMAILS_PER_HOUR` (default `100`).
  - An atomic **Redis Lua script** checks the current 1-hour window counter.
  - If counter $\le$ limit: Increments the counter and sends immediately.
  - If counter $>$ limit: The script computes the timestamp for the next available hour window and spaces out rescheduled jobs to prevent a thundering herd.
  - **Zero-Drop Guarantee:** The worker calls:
    ```typescript
    await job.moveToDelayed(nextHourTimestamp, token);
    throw new DelayedError();
    ```
    The job is never failed or dropped; it simply waits in Redis until the next hour window opens.
- **Slack Notification:** The moment the rate limit is hit, the worker dispatches a formatted alert card to Slack.

---

## 🚀 Running the Application

### Prerequisites
- **Node.js** ≥ 20
- **pnpm** ≥ 10
- **Docker & Docker Compose**

---

### Option A: Start Everything Together (Recommended)

#### Step 1: Start Docker Infrastructure
```bash
docker compose up -d
```
Starts PostgreSQL (port `5433`), Redis (port `6379`), and Elasticsearch (port `9200`). Verify with `docker ps`.

#### Step 2: Initialize Database Schema
```bash
pnpm --filter @mailq/db exec prisma generate
pnpm --filter @mailq/db exec prisma db push
```

#### Step 3: Build Shared Packages
```bash
pnpm --filter @mailq/utils run build
pnpm --filter @mailq/bullmq run build
```

#### Step 4: Run All Apps
```bash
pnpm dev
```
Starts the API (`http://localhost:3030`), Web UI (`http://localhost:5173`), and Mail Worker concurrently.

---

### Option B: Start Services Individually

If you prefer separate terminal windows:

```bash
# Terminal 1 — Start Docker Containers
docker compose up -d

# Terminal 2 — Mediatr API Gateway (Express)
pnpm --filter @mailq/mediatr run dev
# Running on http://localhost:3030

# Terminal 3 — Mail Sending Worker (BullMQ + SMTP)
pnpm --filter @mailq/mail run dev
# Background process listening on Redis

# Terminal 4 — Frontend Web UI (Vite + React)
pnpm --filter @mailq/web run dev
# Running on http://localhost:5173
```

---

## 📧 Setting Up Ethereal Email & SMTP

[Ethereal Email](https://ethereal.email) is a free fake SMTP service for testing email applications without sending real spam.

### 1. Generating Free Ethereal Credentials
1. Go to [https://ethereal.email/create](https://ethereal.email/create) and click **Create Ethereal Account**.
2. It will display a temporary username (email) and password.

### 2. Multi-Account Round-Robin Pool
MailQ supports rotating multiple SMTP accounts round-robin to distribute sending load. In `apps/mail/.env`:

```env
SMTP_HOST=smtp.ethereal.email
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your_user@ethereal.email
SMTP_PASS=your_password

# Multi-account pool (rotates sequentially on each send)
SMTP_ACCOUNTS='[
  {"name":"Sender 1","host":"smtp.ethereal.email","port":587,"secure":false,"user":"account1@ethereal.email","pass":"pass1","from":"MailQ Sender 1 <account1@ethereal.email>"},
  {"name":"Sender 2","host":"smtp.ethereal.email","port":587,"secure":false,"user":"account2@ethereal.email","pass":"pass2","from":"MailQ Sender 2 <account2@ethereal.email>"},
  {"name":"Sender 3","host":"smtp.ethereal.email","port":587,"secure":false,"user":"account3@ethereal.email","pass":"pass3","from":"MailQ Sender 3 <account3@ethereal.email>"}
]'
```

### 3. Viewing Sent Emails
Whenever an email is delivered, MailQ logs the Ethereal web preview URL in the worker console and stores it in the database. You can click the **"View sent email in Ethereal inbox"** link inside the Email Detail drawer in the Web UI to inspect the delivered email!

---

## 🔧 Environment Variables Guide

Copy each `.env.example` to `.env` in the respective directory:

### 1. `apps/mediatr/.env` (API Gateway)
| Variable | Description | Example |
| :--- | :--- | :--- |
| `PORT` | HTTP port for API gateway | `3030` |
| `REDIS_URL` | Redis connection URL | `redis://localhost:6379` |
| `CLIENT_SERVER_LOCATION` | CORS allowed web origin | `http://localhost:5173` |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://mailq:mailq_secret@localhost:5433/mailq` |
| `ELASTICSEARCH_URL` | Elasticsearch search index URL | `http://localhost:9200` |
| `SESSION_SECRET` | 32+ character key for signed JWT cookies | `mailq-session-secret-key-development-32chars` |
| `GOOGLE_CLIENT_ID` | Google OAuth Client ID | `745872717322-...apps.googleusercontent.com` |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Client Secret | `GOCSPX-...` |
| `GOOGLE_CALLBACK_URL` | Google OAuth redirect callback | `http://localhost:3030/api/v1/auth/google/callback` |
| `SLACK_WEBHOOK_URL` | *(Optional)* Default Slack webhook | `https://hooks.slack.com/services/...` |

### 2. `apps/mail/.env` (Background Worker)
| Variable | Description | Example |
| :--- | :--- | :--- |
| `PORT` | Health check port | `4040` |
| `REDIS_URL` | Redis connection URL | `redis://localhost:6379` |
| `MAX_EMAILS_PER_HOUR` | Max allowed emails per hour window | `100` |
| `SMTP_HOST` | Primary SMTP host | `smtp.ethereal.email` |
| `SMTP_PORT` | SMTP port | `587` |
| `SMTP_SECURE` | Use SSL/TLS | `false` |
| `SMTP_USER` | SMTP username | `your_user@ethereal.email` |
| `SMTP_PASS` | SMTP password | `your_pass` |
| `SENDER_MAIL` | Default From header | `"MailQ <your_user@ethereal.email>"` |
| `SMTP_ACCOUNTS` | JSON array of round-robin SMTP senders | `[{"name":"Sender 1",...}]` |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://mailq:mailq_secret@localhost:5433/mailq` |
| `ELASTICSEARCH_URL` | Elasticsearch connection URL | `http://localhost:9200` |
| `SLACK_WEBHOOK_URL` | *(Optional)* Fallback Slack webhook URL | `https://hooks.slack.com/services/...` |

### 3. `apps/web/.env` (Frontend)
| Variable | Description | Example |
| :--- | :--- | :--- |
| `VITE_MEDIATR_SERVER_LOCATION` | Backend API Gateway base URL | `http://localhost:3030` |

### 4. `packages/db/.env` (Prisma)
| Variable | Description | Example |
| :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://mailq:mailq_secret@localhost:5433/mailq` |

---

## 📊 Live BullMQ Dashboard

MailQ exposes a live queue management dashboard powered by `@bull-board` at:

```
http://localhost:3030/admin/queues
```

- **Features:** Real-time visibility into all 4 queues (`send-mail-high-priority-queue`, `send-mail-medium-priority-queue`, `send-mail-low-priority-queue`, and `send-mail-queue`).
- **Live Inspection:** View job payloads, retry counts, execution times, active jobs, delayed jobs, and failed error stacks.
- **One-Click UI Access:** Click **"Queue Dashboard"** in the web sidebar to open it in a new tab.

---

## 🔔 Slack Alerts Integration

- **Trigger:** Sent automatically the moment a sender exceeds the hourly sending limit.
- **Dynamic Connect/Disconnect:** The Slack webhook URL is stored in Redis (`mailq:slack:webhook_url`). Users can connect or disconnect Slack directly from the UI or via `POST /api/v1/settings/slack` with **zero server restart or redeploy**.
- **Safe Execution:** If Slack is not connected, rate-limit hits safely skip alerting without crashing the worker.
- **Spam Prevention:** An atomic Redis cooldown lock (`SET NX EX 3600`) ensures at most 1 alert per hour window per sender.

---

## 📡 API Reference

### Scheduling & Emails
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/v1/mail/schedule` | Schedule bulk email campaign with delay, hourly limits, and lead list |
| `POST` | `/api/v1/mail/send` | Queue single email with priority and optional schedule time |
| `GET` | `/api/v1/mail/scheduled` | List scheduled emails for authenticated user (supports search `?q=`) |
| `GET` | `/api/v1/mail/sent` | List dispatched & failed emails (supports search `?q=`) |
| `GET` | `/api/v1/mail/stats` | Retrieve queue counts for UI badges |
| `DELETE`| `/api/v1/mail/:id` | Cancel and remove a scheduled email |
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