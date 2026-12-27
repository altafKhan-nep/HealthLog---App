import { Request, Response, NextFunction } from "express";

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: "Not found" });
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON body" });
  }
  if (err?.code === "LIMIT_FILE_SIZE") {
    return res.status(413).json({ error: "File is too large" });
  }
  if (err?.name === "CastError") {
    return res.status(400).json({ error: "Invalid identifier" });
  }
  if (err?.name === "ValidationError") {
    return res.status(400).json({ error: "Invalid input" });
  }
  console.error("[server] unhandled error:", err);
  return res.status(500).json({ error: "Internal server error" });
}
