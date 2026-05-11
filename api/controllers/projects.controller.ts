import type { Request, Response } from "express";
import * as projectsService from "../services/projects.service";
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
      console.error("[ProjectsController] Unhandled error:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  };
}

export const create = handle(async (req: any, res) => {
  const project = await projectsService.createProject({
    userId: req.user.userId,
    organizationId: req.body.organizationId,
    name: req.body.name,
    platform: req.body.platform,
  });
  res.status(201).json(project);
});

export const list = handle(async (req: any, res) => {
  const projects = await projectsService.listProjects(req.user.userId);
  res.json(projects);
});

export const get = handle(async (req: any, res) => {
  const project = await projectsService.getProject(
    req.user.userId,
    req.params.projectId as string,
  );
  res.json(project);
});

export const remove = handle(async (req: any, res) => {
  await projectsService.deleteProject(
    req.user.userId,
    req.params.projectId as string,
  );
  res.json({ success: true });
});
