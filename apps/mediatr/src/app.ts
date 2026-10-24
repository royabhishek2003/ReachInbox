import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { queues } from "./bullMQ/config.bullmq.js";
import router from "./routes/router.js";

const app = express();

const clientOrigin = process.env.CLIENT_SERVER_LOCATION || "http://localhost:5173";

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin or from local dev clients
      if (!origin || origin === clientOrigin || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")) {
        callback(null, origin || true);
      } else {
        callback(null, origin);
      }
    },
    credentials: true,
    methods: ["POST", "GET", "OPTIONS", "PUT", "DELETE"],
  })
);

app.use(cookieParser());
app.use(express.json({ limit: "10mb" }));

// BullMQ Live Queue Visibility Dashboard (Notion requirement)
const serverAdapter = new ExpressAdapter();
serverAdapter.setBasePath("/admin/queues");

createBullBoard({
  queues: [
    new BullMQAdapter(queues.sendMailQueue),
    new BullMQAdapter(queues.sendMailHighPriorityQueue),
    new BullMQAdapter(queues.sendMailMediumPriorityQueue),
    new BullMQAdapter(queues.sendMailLowPriorityQueue),
  ],
  serverAdapter,
});

app.use("/admin/queues", serverAdapter.getRouter());

app.use("/api/v1", router);

export default app;
