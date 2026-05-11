import Redis from "ioredis";

// -------------------------------------------------------
// Redis connection
//
// One shared connection used by:
//   - Ingestion API  (rate limiting, idempotency checks)
//   - BullMQ queues  (job storage — BullMQ creates its own
//                     connections internally, but we pass
//                     the config, not a shared instance)
//   - Workers        (same config)
//
// BullMQ requires its own dedicated connections and does NOT
// share a connection with application code. So we export
// both a live `redis` client for app use, and a `redisConfig`
// object that BullMQ/IORedis accepts when creating queues
// and workers.
// -------------------------------------------------------

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

// App-level Redis client (rate limiting, misc lookups)
export const redis = new Redis(REDIS_URL, {
  // Reconnect automatically — the ingestion API should never
  // crash just because Redis had a blip.
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  lazyConnect: true,
});

redis.on("error", (err) => {
  console.error("[Redis] Connection error:", err.message);
});

redis.on("connect", () => {
  console.info("[Redis] Connected");
});

// BullMQ connection config — passed to Queue and Worker constructors.
// BullMQ manages its own connection lifecycle.
export const redisConfig = {
  connection: {
    host: new URL(REDIS_URL).hostname,
    port: parseInt(new URL(REDIS_URL).port || "6379", 10),
    password: new URL(REDIS_URL).password || undefined,
  },
};
