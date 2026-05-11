import type { FastifyInstance } from "fastify";
import { ZodError } from "zod";
import { prisma } from "../../lib/prisma";
import { redis } from "../../lib/redis";
import { eventQueue } from "../../queues/index";
import { eventPayloadSchema } from "../schemas/event.schema";

// -------------------------------------------------------
// POST /api/:projectId/events
//
// Flow:
//   1. Extract + validate the DSN public key from Authorization header
//   2. Look up the project — confirm it exists and the key matches
//   3. Rate limit by project (sliding window via Redis)
//   4. Validate the event payload with Zod
//   5. Check for duplicate event_id (idempotency)
//   6. Push job into BullMQ
//   7. Return 202 Accepted
//
// This route does zero DB writes for the event itself.
// The worker handles all processing and storage.
// -------------------------------------------------------

const RATE_LIMIT_MAX = 100; // max events per window per project
const RATE_LIMIT_WINDOW_SEC = 60; // window size in seconds

export async function eventsRoute(fastify: FastifyInstance) {
  fastify.post<{
    Params: { projectId: string };
  }>("/api/:projectId/events", async (request, reply) => {
    const { projectId } = request.params;

    // --------------------------------------------------
    // 1. Parse Authorization header
    // Expected format: "DSN <publicKey>"
    // --------------------------------------------------
    const authHeader = request.headers["authorization"] ?? "";
    const publicKey = extractPublicKey(authHeader);

    if (!publicKey) {
      return reply.status(401).send({
        error:
          "Missing or malformed Authorization header. Expected: DSN <public_key>",
      });
    }

    // --------------------------------------------------
    // 2. Look up project — verify it exists and the key matches
    // --------------------------------------------------
    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true, public_key: true },
    });

    if (!project || project.public_key !== publicKey) {
      // Return 401 for both "project not found" and "wrong key"
      // so we don't leak which project IDs exist.
      return reply.status(401).send({ error: "Invalid DSN" });
    }

    // --------------------------------------------------
    // 3. Rate limit — sliding window per project in Redis
    // Key: monitra:rl:<projectId>
    // --------------------------------------------------
    const rateLimitKey = `monitra:rl:${projectId}`;
    const currentCount = await redis.incr(rateLimitKey);

    if (currentCount === 1) {
      // First event in this window — set the expiry
      await redis.expire(rateLimitKey, RATE_LIMIT_WINDOW_SEC);
    }

    if (currentCount > RATE_LIMIT_MAX) {
      const ttl = await redis.ttl(rateLimitKey);
      reply.header("Retry-After", String(ttl));
      return reply.status(429).send({
        error: `Rate limit exceeded. Max ${RATE_LIMIT_MAX} events per ${RATE_LIMIT_WINDOW_SEC}s.`,
      });
    }

    // --------------------------------------------------
    // 4. Validate payload
    // --------------------------------------------------
    let payload;
    try {
      payload = eventPayloadSchema.parse(request.body);
    } catch (err) {
      if (err instanceof ZodError) {
        return reply.status(400).send({
          error: "Invalid event payload",
          issues: err.issues.map((e) => ({
            path: e.path.join("."),
            message: e.message,
          })),
        });
      }
      throw err;
    }

    // --------------------------------------------------
    // 5. Idempotency — deduplicate by event_id
    // We use Redis with a short TTL rather than a DB lookup
    // to keep this path fast. The worker also has a DB-level
    // unique constraint as the final safety net.
    // --------------------------------------------------
    const dedupKey = `monitra:dedup:${payload.event_id}`;
    const alreadySeen = await redis.set(dedupKey, "1", "EX", 3600, "NX");

    if (alreadySeen === null) {
      // NX means "set only if not exists" — null means the key existed
      return reply.status(202).send({ id: payload.event_id, duplicate: true });
    }

    // --------------------------------------------------
    // 6. Enqueue — push to BullMQ for the worker to process
    // --------------------------------------------------
    await eventQueue.add(
      "process-event",
      {
        rawEvent: payload,
        projectId: project.id,
      },
      {
        // Use event_id as the BullMQ job ID so BullMQ itself
        // also deduplicates if the same event arrives twice
        // before Redis TTL expires.
        jobId: payload.event_id,
        priority: payload.level === "fatal" ? 1 : 2, // fatal events jump the queue
      },
    );

    // --------------------------------------------------
    // 7. Respond immediately — do not await processing
    // --------------------------------------------------
    return reply.status(202).send({ id: payload.event_id });
  });
}

// -------------------------------------------------------
// Helpers
// -------------------------------------------------------

// "DSN abc123" → "abc123"
function extractPublicKey(authHeader: string): string | null {
  const match = authHeader.match(/^DSN\s+(.+)$/i);
  return match?.[1]?.trim() ?? null;
}
