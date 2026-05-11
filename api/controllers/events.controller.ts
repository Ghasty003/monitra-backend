import type { Request, Response } from "express";
import * as eventsService from "../services/events.service";
import { AppError } from "../services/auth.service";

function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return async (req: Request, res: Response) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof AppError) {
        res.status(err.statusCode).json({ error: err.message });
        return;
      }
      console.error("[EventsController] Unhandled error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  };
}

export const list = handle(async (req: any, res) => {
  const result = await eventsService.listEvents({
    userId: req.user.userId,
    issueId: req.query.issueId as string,
    page: Number(req.query.page ?? 1),
    limit: Number(req.query.limit ?? 25),
  });
  res.json(result);
});

export const get = handle(async (req: any, res) => {
  const event = await eventsService.getEvent(
    req.user.userId,
    req.params.eventId as string,
  );
  res.json(event);
});
