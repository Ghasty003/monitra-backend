// -------------------------------------------------------
// These types mirror the SDK's types.ts exactly.
// They live here so the backend can type-check event payloads
// without importing from the SDK package.
// -------------------------------------------------------

export type EventLevel = "fatal" | "error" | "warning" | "info" | "debug";
export type Platform = "javascript" | "node";

export interface StackFrame {
  filename: string;
  function: string;
  lineno?: number;
  colno?: number;
  in_app: boolean;
}

export type BreadcrumbType =
  | "default"
  | "navigation"
  | "http"
  | "user"
  | "error"
  | "console";

export interface Breadcrumb {
  timestamp: string;
  type: BreadcrumbType;
  category: string;
  message?: string;
  data?: Record<string, unknown>;
  level?: EventLevel;
}

export interface MonitraEvent {
  event_id: string;
  timestamp: string;
  platform: Platform;
  level: EventLevel;

  exception?: {
    values: {
      type: string;
      value: string;
      stacktrace: { frames: StackFrame[] };
    }[];
  };

  message?: string;
  breadcrumbs: Breadcrumb[];

  user?: {
    id?: string;
    email?: string;
    username?: string;
    ip_address?: string;
  };

  request?: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
  };

  tags: Record<string, string>;
  extra: Record<string, unknown>;
  release?: string;
  environment?: string;

  sdk: {
    name: string;
    version: string;
  };
}
