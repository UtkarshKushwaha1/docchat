import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ error: err.issues.map((i) => i.message).join("; ") });
    return;
  }
  const maybe = err as { code?: string; message?: string };
  if (maybe?.code === "LIMIT_FILE_SIZE") {
    res.status(413).json({ error: "File is too large (max 30 MB)." });
    return;
  }
  console.error("[api] unhandled error", err);
  res.status(500).json({ error: "Something went wrong." });
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Express 5 route params are strings; reject anything that isn't a UUID before it reaches SQL. */
export function uuidParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string" || !UUID_RE.test(value)) throw new HttpError(404, "Not found.");
  return value;
}
