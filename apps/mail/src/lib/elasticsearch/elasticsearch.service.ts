import { Client } from "@elastic/elasticsearch";
import type { Email } from "@mailq/db";

const ELASTICSEARCH_URL = process.env.ELASTICSEARCH_URL || "http://localhost:9200";
const INDEX_NAME = "mailq-emails";

let esClient: Client | null = null;

function getClient(): Client {
  if (!esClient) {
    esClient = new Client({ node: ELASTICSEARCH_URL });
  }
  return esClient;
}

/**
 * Ensure the Elasticsearch index exists with the proper mappings.
 * Called once at startup — safe to call multiple times.
 */
export async function ensureIndex(): Promise<void> {
  try {
    const client = getClient();
    const exists = await client.indices.exists({ index: INDEX_NAME });
    if (!exists) {
      await client.indices.create({
        index: INDEX_NAME,
        body: {
          mappings: {
            properties: {
              to: { type: "keyword" },
              subject: { type: "text", fields: { keyword: { type: "keyword" } } },
              html: { type: "text", index: false },
              priority: { type: "keyword" },
              status: { type: "keyword" },
              smtpSender: { type: "keyword" },
              scheduledAt: { type: "date" },
              createdAt: { type: "date" },
              sentAt: { type: "date" },
              updatedAt: { type: "date" },
              attemptCount: { type: "integer" },
              providerMsgId: { type: "keyword" },
              errorDetails: { type: "text" },
            },
          },
        },
      });
      console.info(`[Elasticsearch] Created index '${INDEX_NAME}'`);
    }
  } catch (err) {
    console.warn("[Elasticsearch] Failed to ensure index — indexing will be retried later:", (err as Error).message);
  }
}

/**
 * Index or update an email document in Elasticsearch.
 * Uses the stable database UUID as the document ID.
 * Fire-and-forget with error logging — ES is not the source of truth.
 */
export async function indexEmail(email: Email): Promise<void> {
  try {
    const client = getClient();
    await client.index({
      index: INDEX_NAME,
      id: email.id,
      body: {
        to: email.to,
        subject: email.subject,
        html: email.html,
        priority: email.priority,
        status: email.status,
        smtpSender: email.smtpSender,
        scheduledAt: email.scheduledAt,
        createdAt: email.createdAt,
        sentAt: email.sentAt,
        updatedAt: email.updatedAt,
        attemptCount: email.attemptCount,
        providerMsgId: email.providerMsgId,
        errorDetails: email.errorDetails,
      },
    });
  } catch (err) {
    console.warn(`[Elasticsearch] Failed to index email ${email.id}:`, (err as Error).message);
  }
}

/**
 * Search emails in Elasticsearch.
 */
export async function searchEmails(params: {
  query?: string;
  to?: string;
  status?: string;
  priority?: string;
  from?: number;
  size?: number;
}): Promise<{ hits: Array<{ _id: string; _source: Record<string, unknown> }>; total: number }> {
  const client = getClient();
  const must: Array<Record<string, unknown>> = [];

  if (params.query) {
    must.push({
      multi_match: {
        query: params.query,
        fields: ["to", "subject", "errorDetails"],
      },
    });
  }
  if (params.to) {
    must.push({ term: { to: params.to } });
  }
  if (params.status) {
    must.push({ term: { status: params.status } });
  }
  if (params.priority) {
    must.push({ term: { priority: params.priority } });
  }

  const body = must.length > 0
    ? { query: { bool: { must } } }
    : { query: { match_all: {} } };

  const result = await client.search({
    index: INDEX_NAME,
    body,
    from: params.from ?? 0,
    size: params.size ?? 50,
    sort: [{ createdAt: { order: "desc" } }],
  });

  const hits = (result.hits.hits as Array<{ _id: string; _source: Record<string, unknown> }>);
  const total = typeof result.hits.total === "number"
    ? result.hits.total
    : (result.hits.total as { value: number }).value;

  return { hits, total };
}
