const VERBOSE = process.env.VERBOSE_LOGS === "true";

export function log(prefix: string, message: string, data?: unknown): void {
  if (data !== undefined) {
    console.log(`[${prefix}]`, message, typeof data === "string" ? data : JSON.stringify(data));
  } else {
    console.log(`[${prefix}]`, message);
  }
}

export function verbose(prefix: string, message: string, data?: unknown): void {
  if (!VERBOSE) return;
  log(prefix, message, data);
}

export function error(prefix: string, message: string, data?: unknown): void {
  if (data !== undefined) {
    console.error(`[${prefix}]`, message, typeof data === "string" ? data : JSON.stringify(data));
  } else {
    console.error(`[${prefix}]`, message);
  }
}

export function logCurl(prefix: string, method: string, url: string, headers: Record<string, string>, body?: string): void {
  if (!VERBOSE) return;
  const parts = [`curl -X ${method} '${url}'`];
  for (const [key, value] of Object.entries(headers)) {
    parts.push(`-H '${key}: ${value}'`);
  }
  if (body) {
    parts.push(`-d '${body}'`);
  }
  console.log(`[${prefix}:curl]`, parts.join(" \\\n  "));
}

export function isVerbose(): boolean {
  return VERBOSE;
}

export const maskSecret = (value: unknown, keep = 8): string => {
  if (typeof value !== "string" || value.length === 0) return "none";
  return value.length <= keep ? "***" : `${value.slice(0, keep)}...`;
};

const LOGGABLE_RESPONSE_KEYS = ["message", "event", "success", "ok"];

export const summarizeResponse = (body: unknown): string => {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return "";
  const picked: Record<string, string | boolean> = {};
  for (const key of LOGGABLE_RESPONSE_KEYS) {
    const value = (body as Record<string, unknown>)[key];
    if (typeof value === "string") picked[key] = value.slice(0, 200);
    else if (typeof value === "boolean") picked[key] = value;
  }
  return Object.keys(picked).length > 0 ? JSON.stringify(picked) : "";
};
