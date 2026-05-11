import { z } from "zod";

// -------------------------------------------------------
// Zod schema for incoming SDK events.
//
// This runs before anything is enqueued. If the payload
// doesn't match, we return 400 immediately — bad data
// never reaches the queue or the database.
//
// We use .passthrough() on some objects so that extra
// fields from future SDK versions don't cause rejections.
// We strip unknown fields at the top level intentionally.
// -------------------------------------------------------

const stackFrameSchema = z.object({
  filename: z.string(),
  function: z.string(),
  lineno: z.number().int().optional(),
  colno: z.number().int().optional(),
  in_app: z.boolean(),
});

const breadcrumbSchema = z.object({
  timestamp: z.string(),
  type: z.enum(["default", "navigation", "http", "user", "error", "console"]),
  category: z.string(),
  message: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  level: z.enum(["fatal", "error", "warning", "info", "debug"]).optional(),
});

const exceptionValueSchema = z.object({
  type: z.string(),
  value: z.string(),
  stacktrace: z.object({
    frames: z.array(stackFrameSchema),
  }),
});

export const eventPayloadSchema = z.object({
  event_id: z.string().uuid(),
  timestamp: z.string().datetime({ offset: true }),
  platform: z.enum(["javascript", "node"]),
  level: z.enum(["fatal", "error", "warning", "info", "debug"]),

  exception: z
    .object({
      values: z.array(exceptionValueSchema).min(1),
    })
    .optional(),

  message: z.string().max(8192).optional(),

  breadcrumbs: z.array(breadcrumbSchema).max(200).default([]),

  user: z
    .object({
      id: z.string().optional(),
      email: z.string().optional(),
      username: z.string().optional(),
      ip_address: z.string().optional(),
    })
    .optional(),

  request: z
    .object({
      url: z.string(),
      method: z.string().optional(),
      headers: z.record(z.string(), z.string()).optional(),
    })
    .optional(),

  tags: z.record(z.string(), z.string()).default({}),
  extra: z.record(z.string(), z.unknown()).default({}),

  release: z.string().max(256).optional(),
  environment: z.string().max(64).optional(),

  sdk: z.object({
    name: z.string(),
    version: z.string(),
  }),
});

export type ValidatedEventPayload = z.infer<typeof eventPayloadSchema>;
