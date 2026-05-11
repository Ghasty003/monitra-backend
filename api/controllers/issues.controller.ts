import type { Request, Response } from "express";
import * as issuesService from "../services/issues.service";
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
      console.error("[IssuesController] Unhandled error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  };
}

export const list = handle(async (req: any, res) => {
  const result = await issuesService.listIssues({
    userId: req.user.userId,
    projectId: req.query.projectId as string,
    status: req.query.status as any,
    level: req.query.level as any,
    page: Number(req.query.page ?? 1),
    limit: Number(req.query.limit ?? 25),
  });
  res.json(result);
});

export const get = handle(async (req: any, res) => {
  const issue = await issuesService.getIssue(
    req.user.userId,
    req.params.issueId as string,
  );
  res.json(issue);
});

export const updateStatus = handle(async (req: any, res) => {
  const result = await issuesService.updateIssueStatus(
    req.user.userId,
    req.params.issueId as string,
    req.body.status,
  );
  res.json(result);
});
