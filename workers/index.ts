import { Worker } from "bullmq";
import { redisConfig } from "../lib/redis";
import { processEventJob } from "./processors/event.processor";
import type { EventJobPayload } from "../queues/index";

// -------------------------------------------------------
// Worker — Process 2
//
// Picks up jobs from the events:raw queue and runs them
// through the event processor.
//
// Run with:   npm run worker
//
// You can scale this horizontally — spin up multiple worker
// processes and BullMQ will distribute jobs between them.
// Each job is processed by exactly one worker (at-least-once
// delivery, but our DB unique constraint handles duplicates).
// -------------------------------------------------------

const CONCURRENCY = parseInt(process.env.WORKER_CONCURRENCY ?? "5", 10);

async function start() {
  console.info(`[Worker] Starting with concurrency=${CONCURRENCY}`);

  const worker = new Worker<EventJobPayload>(
    "events-raw",
    async (job) => {
      await processEventJob(job);
    },
    {
      connection: redisConfig.connection,
      concurrency: CONCURRENCY,
    },
  );

  // --------------------------------------------------
  // Worker lifecycle events
  // --------------------------------------------------

  worker.on("completed", (job) => {
    console.info(`[Worker] Job ${job.id} completed`);
  });

  worker.on("failed", (job, err) => {
    console.error(
      `[Worker] Job ${job?.id} failed (attempt ${job?.attemptsMade}):`,
      err.message,
    );
  });

  worker.on("error", (err) => {
    console.error("[Worker] Worker error:", err.message);
  });

  // --------------------------------------------------
  // Graceful shutdown
  // Wait for active jobs to finish before closing.
  // --------------------------------------------------
  async function shutdown() {
    console.info("[Worker] Shutting down — waiting for active jobs...");
    await worker.close();
    console.info("[Worker] Shut down cleanly");
    process.exit(0);
  }

  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  console.info("[Worker] Listening on queue: events-raw");
}

start().catch((err) => {
  console.error("[Worker] Failed to start:", err);
  process.exit(1);
});
