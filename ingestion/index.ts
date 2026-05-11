import Fastify from "fastify";
import cors from "@fastify/cors";
import { redis } from "../lib/redis";
import { eventsRoute } from "./routes/events";

// -------------------------------------------------------
// Ingestion API — Process 1
//
// A lean Fastify server whose only job is to receive events
// from the SDK and push them into the queue.
//
// Run with:   npm run ingestion
// Port:       process.env.INGESTION_PORT (default 3001)
// -------------------------------------------------------

const PORT = parseInt(process.env.INGESTION_PORT ?? "3001", 10);
const HOST = process.env.HOST ?? "0.0.0.0";

async function build() {
  const app = Fastify({
    logger: {
      level: process.env.NODE_ENV === "production" ? "warn" : "info",
    },
    // Trust proxy headers (X-Forwarded-For) if you're behind Nginx/Caddy.
    // Required for accurate IP resolution when hosted on a VPS.
    trustProxy: true,
  });

  // --------------------------------------------------
  // Plugins
  // --------------------------------------------------

  await app.register(cors, {
    // In production, replace '*' with your actual frontend domain.
    // The SDK sends events from the user's browser, so CORS is needed.
    origin: process.env.CORS_ORIGIN ?? "*",
    methods: ["POST", "OPTIONS"],
  });

  // --------------------------------------------------
  // Health check
  // Your VPS load balancer / uptime monitor hits this.
  // --------------------------------------------------
  app.get("/health", async () => ({
    status: "ok",
    service: "monitra-ingestion",
    timestamp: new Date().toISOString(),
  }));

  // --------------------------------------------------
  // Routes
  // --------------------------------------------------
  await app.register(eventsRoute);

  return app;
}

async function start() {
  // Connect Redis before accepting traffic
  await redis.connect();

  const app = await build();

  await app.listen({ port: PORT, host: HOST });
  console.info(`[Ingestion] Server running on port ${PORT}`);
}

// Graceful shutdown — wait for in-flight requests to finish
// before closing connections. Important on a VPS where the
// process is restarted by systemd or PM2.
async function shutdown(app: Awaited<ReturnType<typeof build>>) {
  console.info("[Ingestion] Shutting down...");
  await app.close();
  await redis.quit();
  process.exit(0);
}

start().catch((err) => {
  console.error("[Ingestion] Failed to start:", err);
  process.exit(1);
});
