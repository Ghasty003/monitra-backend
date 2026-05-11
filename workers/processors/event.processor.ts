import type { Job } from "bullmq";
import { createHash } from "crypto";
import { prisma } from "../../lib/prisma";
import type { EventJobPayload } from "../../queues/index";
import type { MonitraEvent, StackFrame } from "../../types/sdk";

// -------------------------------------------------------
// Event Processor
//
// Called by the BullMQ Worker for every job in events:raw.
//
// Steps (in order):
//   1. Sanitize PII (server-side safety net)
//   2. Build Issue title + culprit
//   3. Fingerprint → determine which Issue this belongs to
//   4. Upsert Issue (create or increment counters)
//   5. Store Event linked to that Issue
// -------------------------------------------------------

export async function processEventJob(
  job: Job<EventJobPayload>,
): Promise<void> {
  const { rawEvent, projectId } = job.data;

  // --------------------------------------------------
  // 1. Sanitize PII — strip sensitive fields server-side.
  // The SDK already does this, but we never trust the client.
  // --------------------------------------------------
  const event = sanitizeEvent(rawEvent);

  // --------------------------------------------------
  // 2. Derive Issue metadata from the event
  // --------------------------------------------------
  const { title, culprit } = buildIssueMeta(event);

  // --------------------------------------------------
  // 3. Fingerprint — deterministic hash that groups events
  // with the same root cause into the same Issue.
  // --------------------------------------------------
  const fingerprint = buildFingerprint(event, projectId);

  // --------------------------------------------------
  // 4. Upsert Issue
  //
  // We use a raw SQL upsert via prisma.$executeRaw for the
  // counter increment because Prisma's upsert doesn't support
  // atomic increments on conflict. Without this, two workers
  // processing the same fingerprint simultaneously would both
  // read event_count = 0 and both write event_count = 1,
  // losing one count. The SQL ON CONFLICT DO UPDATE is atomic.
  // --------------------------------------------------
  const issue = await upsertIssue({
    projectId,
    fingerprint,
    title,
    culprit,
    level: event.level,
    lastSeen: new Date(event.timestamp),
  });

  // --------------------------------------------------
  // 5. Store Event
  //
  // We use createMany with skipDuplicates so that if the same
  // event_id arrives twice (SDK retry that slipped through the
  // Redis dedup check), the second insert is silently ignored.
  // --------------------------------------------------
  await prisma.event.createMany({
    data: [
      {
        id: event.event_id,
        issue_id: issue.id,
        project_id: projectId,
        level: mapLevel(event.level),
        timestamp: new Date(event.timestamp),
        error_type: event.exception?.values[0]?.type ?? null,
        error_value: event.exception?.values[0]?.value ?? null,
        stacktrace: event.exception?.values[0]?.stacktrace ?? (null as any),
        breadcrumbs: (event.breadcrumbs ?? []) as any,
        user_context: event.user ?? (null as any),
        request: event.request ?? (null as any),
        tags: event.tags ?? {},
        extra: (event.extra ?? {}) as any,
        release: event.release ?? null,
        environment: event.environment ?? null,
        sdk_name: event.sdk.name,
        sdk_version: event.sdk.version,
      },
    ],
    skipDuplicates: true,
  });
}

// -------------------------------------------------------
// Fingerprinting
//
// Goal: same bug → same fingerprint → same Issue.
//
// Algorithm:
//   1. Take the error type ("TypeError")
//   2. Strip dynamic values from the message
//      ("User 12345 not found" → "User {int} not found")
//   3. Take the top 3 in-app stack frames (function + filename)
//      — exclude line numbers (they change with every deploy)
//   4. Hash the combination with SHA-1
//
// This is intentionally simple for Phase 1. It handles the
// 80% case well. Custom fingerprinting via SDK tags can be
// added later.
// -------------------------------------------------------

function buildFingerprint(event: MonitraEvent, projectId: string): string {
  const errorType = event.exception?.values[0]?.type ?? "GenericError";
  const rawMessage = event.exception?.values[0]?.value ?? event.message ?? "";
  const normalizedMessage = stripDynamicValues(rawMessage);

  const frames = event.exception?.values[0]?.stacktrace?.frames ?? [];
  // in_app frames first — those are the developer's own code.
  // We want the fingerprint to reflect the developer's code, not library internals.
  const topFrames = frames
    .filter((f) => f.in_app)
    .slice(-3) // innermost 3 frames (array is reversed: index -1 = most recent)
    .map((f) => `${f.function}@${normalizeFilename(f.filename)}`);

  const raw = [projectId, errorType, normalizedMessage, ...topFrames].join("|");

  return createHash("sha1").update(raw).digest("hex");
}

// Replace dynamic parts of error messages so they don't
// produce different fingerprints for the same underlying bug.
function stripDynamicValues(message: string): string {
  return message
    .replace(
      /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
      "{uuid}",
    )
    .replace(/\b\d{4,}\b/g, "{int}") // long numbers (IDs, timestamps)
    .replace(/\b\d+\.\d+\b/g, "{float}") // decimals
    .replace(/"[^"]{0,100}"/g, '"{str}"') // quoted strings
    .replace(/'[^']{0,100}'/g, "'{str}'")
    .trim();
}

// Strip the leading path so the fingerprint doesn't break
// when files move between deploys.
// "webpack:///src/api/users.ts" → "src/api/users.ts"
function normalizeFilename(filename: string): string {
  return filename
    .replace(/^webpack:\/\/\//, "")
    .replace(/^.*node_modules\//, "[node_modules]/")
    .replace(/\?.*$/, ""); // strip query strings from bundled filenames
}

// -------------------------------------------------------
// Issue upsert
// -------------------------------------------------------

interface UpsertIssueInput {
  projectId: string;
  fingerprint: string;
  title: string;
  culprit: string | null;
  level: MonitraEvent["level"];
  lastSeen: Date;
}

async function upsertIssue(input: UpsertIssueInput) {
  const { projectId, fingerprint, title, culprit, level, lastSeen } = input;

  // Try to find existing issue first
  const existing = await prisma.issue.findUnique({
    where: {
      project_id_fingerprint: {
        project_id: projectId,
        fingerprint,
      },
    },
  });

  if (existing) {
    // Atomically increment event_count and update last_seen.
    // We do NOT use prisma.issue.update because two concurrent
    // workers would race. $executeRaw is atomic at the DB level.
    await prisma.$executeRaw`
      UPDATE "Issue"
      SET
        event_count = event_count + 1,
        last_seen   = GREATEST(last_seen, ${lastSeen}),
        status      = CASE
                        WHEN status = 'RESOLVED' THEN 'REGRESSED'::"IssueStatus"
                        ELSE status
                      END,
        updated_at  = NOW()
      WHERE id = ${existing.id}
    `;

    return existing;
  }

  // First time we've seen this fingerprint — create a new Issue
  return prisma.issue.create({
    data: {
      project_id: projectId,
      fingerprint,
      title,
      culprit,
      level: mapLevel(level),
      status: "OPEN",
      event_count: 1,
      first_seen: lastSeen,
      last_seen: lastSeen,
    },
  });
}

// -------------------------------------------------------
// Build Issue title and culprit from event data
// -------------------------------------------------------

function buildIssueMeta(event: MonitraEvent): {
  title: string;
  culprit: string | null;
} {
  const exception = event.exception?.values[0];

  const title = exception
    ? `${exception.type}: ${truncate(exception.value, 255)}`
    : truncate(event.message ?? "Unknown error", 255);

  const culprit = buildCulprit(exception?.stacktrace?.frames ?? []);

  return { title, culprit };
}

// Find the topmost in-app frame to use as the culprit.
// This tells developers "the error came from here" at a glance.
function buildCulprit(frames: StackFrame[]): string | null {
  // Frames are stored innermost-last (most recent = last)
  const topInApp = [...frames].reverse().find((f) => f.in_app);

  if (!topInApp) return null;

  const location = [topInApp.filename, topInApp.lineno]
    .filter(Boolean)
    .join(":");
  return `${topInApp.function} in ${location}`;
}

// -------------------------------------------------------
// PII Sanitization (server-side)
// -------------------------------------------------------

const SENSITIVE_KEYS = new Set([
  "password",
  "passwd",
  "secret",
  "token",
  "api_key",
  "apikey",
  "auth",
  "authorization",
  "cookie",
  "session",
  "ssn",
  "cvv",
  "card_number",
  "credit_card",
  "access_token",
  "refresh_token",
]);

function sanitizeEvent(event: MonitraEvent): MonitraEvent {
  return {
    ...event,
    tags: sanitizeRecord(event.tags),
    extra: sanitizeRecord(event.extra),
    request: event.request
      ? {
          ...event.request,
          headers: sanitizeRecord(event.request.headers ?? {}),
        }
      : undefined,
  };
}

function sanitizeRecord<T extends Record<string, unknown>>(record: T): T {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      result[key] = "[Filtered]";
    } else {
      result[key] = value;
    }
  }
  return result as T;
}

// -------------------------------------------------------
// Helpers
// -------------------------------------------------------

// Map SDK level strings to Prisma enum values
function mapLevel(level: MonitraEvent["level"]) {
  const map = {
    fatal: "FATAL",
    error: "ERROR",
    warning: "WARNING",
    info: "INFO",
    debug: "DEBUG",
  } as const;
  return map[level];
}

function truncate(str: string, max: number): string {
  return str.length <= max ? str : str.slice(0, max) + "…";
}
