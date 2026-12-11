import { DrizzleQueryError } from "drizzle-orm";

// Structured logs that never carry personal data or secrets.
// Two layers: fields with sensitive names are dropped, and every string that
// does get through is scrubbed of emails, phone numbers, keys and connection strings.

type Fields = Record<string, unknown>;

export interface Logger {
  info(event: string, fields?: Fields): void;
  warn(event: string, fields?: Fields): void;
  error(event: string, err: unknown, fields?: Fields): void;
}

const REDACTED = "[redacted]";

const SENSITIVE_KEY =
  /(e-?mail|name|token|cookie|authorization|secret|password|api_?key|key$|resume|url|phone|address|text|body|prompt)/i;

// Order matters: connection strings contain "@", so they go before emails.
const SCRUBBERS: [RegExp, string][] = [
  [/\b[a-z][a-z0-9+.-]*:\/\/[^\s/@]+@\S+/gi, "[connection-string]"],
  [/\bsk-ant-[\w-]+/g, "[api-key]"],
  [/\bBearer\s+\S+/gi, "Bearer [token]"],
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]"],
  [/(\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g, "[phone]"],
];

export function scrub(text: string): string {
  return SCRUBBERS.reduce((s, [pattern, replacement]) => s.replace(pattern, replacement), text);
}

function sanitize(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return scrub(value);
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth > 3) return "[nested]";
  if (Array.isArray(value)) return value.map((v) => sanitize(v, depth + 1));
  if (typeof value === "object") return sanitizeFields(value as Fields, depth + 1);
  return String(value);
}

function sanitizeFields(fields: Fields, depth = 0): Fields {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    out[key] = SENSITIVE_KEY.test(key) ? REDACTED : sanitize(value, depth);
  }
  return out;
}

export interface LoggerOptions {
  // Tests only: also log a coded error's scrubbed message. Library errors such as
  // Better Auth's SCHEMA_MISMATCH keep the actual cause in the message.
  codedErrorMessages?: boolean;
}

// An error's message can quote the values it was given: a Postgres error the bad value, and a failed
// query (Drizzle's wrapper) every value it sent, such as Resume quotes and search words. So for any
// error that is, wraps or quotes a database error, only its name and code are logged. The event says
// which step failed.
function describeError(err: unknown, { codedErrorMessages = false }: LoggerOptions) {
  if (!(err instanceof Error)) return { name: typeof err };
  const code = codeIn(err);
  if (code === undefined && !isAboutAQuery(err)) return { name: err.name, message: scrub(err.message) };
  const name = err instanceof DrizzleQueryError ? "DrizzleQueryError" : err.name;
  const described = code === undefined ? { name } : { name, code };
  return codedErrorMessages ? { ...described, message: scrub(err.message) } : described;
}

// The code of the error or of what caused it, nearest first: a failed query's Postgres code.
export function codeIn(err: unknown, depth = 0): string | number | undefined {
  if (!(err instanceof Error) || depth > 5) return undefined;
  const code = (err as { code?: unknown }).code;
  if (typeof code === "string" || typeof code === "number") return code;
  return codeIn(err.cause, depth + 1);
}

// A failed query, one caused by one, or one whose message was copied into another.
function isAboutAQuery(err: unknown, depth = 0): boolean {
  if (!(err instanceof Error) || depth > 5) return false;
  if (err instanceof DrizzleQueryError || /failed query|\bparams:/i.test(err.message)) return true;
  return isAboutAQuery(err.cause, depth + 1);
}

export function createLogger(
  write: (line: string) => void = (line) => console.log(line),
  options: LoggerOptions = {},
): Logger {
  const emit = (level: string, event: string, fields: Fields = {}, extra: Fields = {}) =>
    write(JSON.stringify({ level, event, ...sanitizeFields(fields), ...extra }));

  return {
    info: (event, fields) => emit("info", event, fields),
    warn: (event, fields) => emit("warn", event, fields),
    error: (event, err, fields) => emit("error", event, fields, { error: describeError(err, options) }),
  };
}

// For scripts whose output is public: an error nothing caught is logged like any other, rather than
// printed whole by Node, and the script fails.
export function logUncaughtErrors(logger: Logger): void {
  process.on("uncaughtException", (err) => {
    logger.error("uncaught_error", err);
    process.exit(1);
  });
  process.on("unhandledRejection", (err) => {
    logger.error("uncaught_error", err);
    process.exit(1);
  });
}
