# MailQ — Email Scheduling & Delivery Pipeline

A **monorepo** managed with [pnpm workspaces](https://pnpm.io/workspaces).
High-performance email scheduling service with priority queues, database persistence, and full-text search.

---

## 📂 Project Structure

```
.
├── apps
│   ├── mail          # Mail worker — consumes queues, sends via SMTP
│   ├── mediatr       # API Gateway — Express REST API
│   └── web           # React frontend — compose, search, track
│
├── packages
│   ├── bullmq        # Shared BullMQ queue configuration
│   ├── db            # Shared Prisma schema & client (PostgreSQL)
│   └── utils         # Shared Zod schemas, types, helpers
│
├── docker-compose.yml  # Redis + PostgreSQL + Elasticsearch
└── package.json
```

---

## 🚀 Quick Start

### Prerequisites
- **Node.js** ≥ 20
- **pnpm** ≥ 10
- **Docker** (for Redis, PostgreSQL, Elasticsearch)

### 1. Start Infrastructure

```bash
docker compose up -d
```

This starts:
| Service         | Port  | Purpose                    |
|----------------|-------|----------------------------|
| Redis          | 6379  | BullMQ job queue backend   |
| PostgreSQL     | 5433  | Email records (source of truth) |
| Elasticsearch  | 9200  | Full-text search index     |

### 2. Install Dependencies

```bash
pnpm install
```

### 3. Set Up Database

```bash
pnpm --filter @mailq/db exec prisma generate
pnpm --filter @mailq/db exec prisma db push
```

### 4. Build Shared Packages

```bash
pnpm --filter @mailq/utils run build
pnpm --filter @mailq/bullmq run build
```

### 5. Environment Configuration

In `apps/mediatr/.env`:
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

### 6. Start Development

```bash
pnpm dev
```

This starts all services in parallel:
- **Mediatr API**: http://localhost:3030
- **Web UI**: http://localhost:5173
- **Mail Worker**: background process

---

## 🏗 Architecture

### Email Flow

```
POST /api/v1/mail/send
  → Zod validation
  → Save to PostgreSQL (source of truth)
  → Index in Elasticsearch (fire-and-forget)
  → Dispatch to priority queue (high/medium/low) with optional delay
  → Priority worker forwards to master send queue
  → Send worker: idempotency check → select SMTP sender → send
  → Update DB status (SENDING → SENT / FAILED)
  → Update Elasticsearch document
```

### Priority Queues

| Queue                          | Worker Concurrency |
|-------------------------------|--------------------|
| `send-mail-high-priority-queue`  | 20                 |
| `send-mail-medium-priority-queue`| 10                 |
| `send-mail-low-priority-queue`   | 5                  |
| `send-mail-queue` (master)       | 40                 |

### Email Status Lifecycle

```
SCHEDULED → SENDING → SENT
                   ↘ RETRYING → SENDING → SENT
                              ↘ FAILED
                   ↘ UNKNOWN (crash recovery)
```

### SMTP Sender Selection
- Multiple Ethereal SMTP accounts configured via `SMTP_ACCOUNTS` env var
- **Round-robin** rotation across sends via `getNextTransporter()`
- Selected sender is recorded in the database for each email

---

## ⏱ Rate Limiting & Window Scheduling

MailQ employs a two-tier rate limiting architecture to protect SMTP providers and ensure reliable delivery:

### 1. Second-by-Second Pacing (BullMQ Queue Limiter)
The send queue (`send-mail-queue`) enforces a **shared rate limit of 1 email per 2 seconds** using BullMQ's built-in `limiter` option:

```typescript
limiter: {
  max: 1,
  duration: 2000,
}
```

- **Shared Across Workers**: BullMQ's limiter is enforced in Redis globally across all concurrent worker instances.
- **Pacing**: Prevents burst traffic and protects downstream SMTP servers from connection spikes.

### 2. Hourly Quota & Window Rollover (`MAX_EMAILS_PER_HOUR`)
To respect provider hourly send quotas, MailQ includes an atomic **Hourly Rate Limiter**:

- **Configurable**: Set `MAX_EMAILS_PER_HOUR` in your environment (default: `100` emails/hour).
- **Zero Job Dropping**: When the hourly quota is reached, jobs are **never dropped or permanently failed**.
- **Next Available Window Rescheduling**:
  - Once the current 1-hour window is exhausted, the system atomically searches for the next available 1-hour window ($H+1$, $H+2$, etc.) using a Redis Lua script.
  - Slots within the future window are allocated sequentially (`windowStart + (slotIndex * interval)`), preserving **FIFO ordering** as much as possible and preventing thundering-herd spikes at the top of the hour.
- **Database & BullMQ Synchronization**:
  - The PostgreSQL database record remains `SCHEDULED`, with `scheduledAt` updated to the target window time and `errorDetails` explaining the rescheduling.
  - The job in BullMQ is delayed using `job.moveToDelayed(targetTime, token)` without consuming retry attempts (`skipAttempt: true`).
- **SMTP Rate Limit Error Handling**:
  - If an SMTP provider returns a rate limit response (e.g. `421`, `450`, `451`, `454`, or quota messages), the worker catches it and automatically reschedules the email into the next available hour window instead of burning attempts or marking it as failed.

**Adjusting:**
- Pacing limit: Modify `limiter` in `apps/mail/src/lib/bullMQ/workers/mail/send/handle-mail-send.worker.ts`.
- Hourly limit: Set `MAX_EMAILS_PER_HOUR=<number>` in `.env`.

---

## 🔄 Recovery & Reconciliation

On startup, the mail worker runs a reconciliation process:

1. **Stuck SENDING records**: Emails marked as `SENDING` in the database when the app crashed. These are marked as `UNKNOWN` because **SMTP may have already accepted the email**. They are NOT blindly retried — manual review is recommended.

2. **Orphaned SCHEDULED/RETRYING records**: Emails saved in the database but whose BullMQ jobs no longer exist in Redis. These are safely re-queued.

> **Important:** Exactly-once SMTP delivery is NOT guaranteed. After a crash during SMTP transmission, the outcome is uncertain. The system errs on the side of caution by marking these as `UNKNOWN` rather than retrying (which could cause duplicate sends).

---

## 🔍 Elasticsearch

- Emails are indexed on creation and updated on every status change
- Uses the stable PostgreSQL UUID as the Elasticsearch document `_id`
- **PostgreSQL is the source of truth** — Elasticsearch is a search index
- If Elasticsearch is temporarily unavailable:
  - Indexing failures are logged but don't block email processing
  - The search API falls back to PostgreSQL queries automatically
- Searchable fields: `to`, `subject`, `status`, `priority`, `scheduledAt`, `createdAt`

---

## 📡 API Endpoints

### `POST /api/v1/mail/send`
Queue a new email.

**Body:**
```json
{
  "to": "user@example.com",
  "subject": "Hello",
  "html": "<h1>Hi!</h1>",
  "priority": "high" | "medium" | "low",
  "scheduledAt": "2025-01-01T12:00:00Z"  // optional
}
```

**Response:**
```json
{
  "message": "Mail Queued",
  "emailId": "uuid",
  "status": "SCHEDULED",
  "scheduledAt": "2025-01-01T12:00:00.000Z"
}
```

### `POST /api/v1/mail/schedule`
Schedule an email campaign with per-recipient pacing, hourly limits, and custom delay.

**Body:**
```json
{
  "subject": "Product Announcement",
  "html": "<h1>Big News!</h1>",
  "recipients": ["alice@example.com", "bob@example.com"],
  "startAt": "2026-10-25T10:00:00Z", // optional
  "delaySeconds": 2,                 // delay between successive emails
  "hourlyLimit": 100,                // max emails per hour window
  "priority": "high" | "medium" | "low"
}
```

### `GET /api/v1/mail/scheduled`
Get all scheduled/queued emails for the authenticated user (supports `?page=1&limit=50&q=query`).

### `GET /api/v1/mail/sent`
Get all delivered/failed emails for the authenticated user (supports `?page=1&limit=50&q=query`).

### `GET /api/v1/mail/stats`
Get queue counts (`scheduledCount`, `sentCount`) for sidebar badges.

### `DELETE /api/v1/mail/:id`
Cancel and remove a scheduled email.

### `GET /api/v1/auth/google`
Initiate Google OAuth 2.0 flow.

### `GET /api/v1/auth/me`
Retrieve currently authenticated user session.

### `POST /api/v1/auth/logout`
Clear user session cookie.

---

## ⏱️ Hourly Rate Limiter, Zero-Drop Policy & Slack Alerts

### Zero-Drop Rollover
When an hourly sending limit is reached:
- **No emails are dropped or permanently failed.**
- BullMQ jobs are rolled over into the next available hour window via `job.moveToDelayed(...)` and Redis sliding window tracking.
- FIFO ordering is preserved across all queues.

### Slack Integration
- The system sends a live Slack alert the moment an hourly limit is reached.
- **Dynamic connect/disconnect:** Slack webhook can be configured in `.env` (`SLACK_WEBHOOK_URL`) or connected/disconnected live via the UI or `POST /api/v1/settings/slack` with **zero server restart or redeploy**.
- If Slack is not connected, rate-limit hits safely skip alerting without crashing.

---

## 📊 Live BullMQ Queue Visibility Dashboard

The BullMQ Dashboard is exposed live at:
```
http://localhost:3030/admin/queues
```
It provides real-time monitoring of all 4 priority queues (`sendMailQueue`, `sendMailHighPriorityQueue`, `sendMailMediumPriorityQueue`, `sendMailLowPriorityQueue`), allowing evaluators to inspect active, delayed, waiting, completed, and failed jobs.

---

## 🔧 Environment Variables

### `apps/mail/.env`
| Variable           | Description                                  |
|-------------------|----------------------------------------------|
| `REDIS_URL`        | Redis connection URL                        |
| `SMTP_HOST`        | SMTP server hostname                        |
| `SMTP_PORT`        | SMTP server port                            |
| `SMTP_ACCOUNTS`    | JSON array of SMTP accounts for round-robin |
| `DATABASE_URL`     | PostgreSQL connection string                |
| `ELASTICSEARCH_URL`| Elasticsearch URL                           |

### `apps/mediatr/.env`
| Variable                | Description                  |
|------------------------|------------------------------|
| `PORT`                  | API server port (default: 3030) |
| `REDIS_URL`             | Redis connection URL         |
| `DATABASE_URL`          | PostgreSQL connection string |
| `ELASTICSEARCH_URL`     | Elasticsearch URL            |
| `CLIENT_SERVER_LOCATION`| CORS allowed origin          |

---

## 🧪 Testing

```bash
# Run tests
pnpm --filter @mailq/mail test

# Watch mode
pnpm --filter @mailq/mail test:watch
```

---

## ⚠️ Known Limitations

1. **No exactly-once SMTP delivery guarantee**: After a crash mid-send, the system marks the email as `UNKNOWN` rather than blindly retrying
2. **Elasticsearch is eventually consistent**: There may be a brief delay between DB updates and search results
3. **Rate limiting is shared across workers**: The 2s minimum delay applies globally, which may be slow for high-volume scenarios — adjust the limiter as needed
4. **Round-robin SMTP selection is in-memory**: If multiple worker processes run, each maintains its own rotation counter
#   R e a c h I n b o x  
 