import "dotenv/config"; // It must be the first import
import "./lib/bullMQ/workers/workers.js";
import { ensureIndex } from "./lib/elasticsearch/elasticsearch.service.js";
import { runReconciliation } from "./lib/recovery/reconciliation.service.js";

// Initialize on startup
(async () => {
  try {
    await ensureIndex();
    console.info("[Startup] Elasticsearch index ready");
  } catch (err) {
    console.warn("[Startup] Elasticsearch index setup failed (non-fatal):", (err as Error).message);
  }

  try {
    await runReconciliation();
  } catch (err) {
    console.warn("[Startup] Recovery/reconciliation failed (non-fatal):", (err as Error).message);
  }
})();
