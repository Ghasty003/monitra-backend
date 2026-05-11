import { Queue } from "bullmq";
import { redisConfig } from "../lib/redis";
import type { MonitraEvent } from "../types/sdk";

// -------------------------------------------------------
// Queue definitions
//
// Queues are defined once here and imported by both the
// ingestion API (to add jobs) and the workers (to process them).
//
// We don't instantiate workers here — workers live in
// src/workers/ and create their own Worker instances that
// listen to these same queue names.
// -------------------------------------------------------

// The payload the ingestion API pushes into the queue.
// Keeps the raw validated event plus the resolved project ID.
export interface EventJobPayload {
  rawEvent: MonitraEvent;
  projectId: string;
}

// The main event pipeline queue.
// Every incoming error event passes through here.
export const eventQueue = new Queue<EventJobPayload>("events-raw", {
  connection: redisConfig.connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 1000, // 1s, 2s, 4s
    },
    // Remove completed jobs after 1 hour — we don't need them
    // once the event is in Postgres.
    removeOnComplete: { age: 60 * 60 },
    // Keep failed jobs for 24 hours for debugging.
    removeOnFail: { age: 24 * 60 * 60 },
  },
});

eventQueue.on("error", (err) => {
  console.error("[Queue:events:raw] Error:", err.message);
});
