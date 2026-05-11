import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import * as projectsController from "../controllers/projects.controller";

export const projectsRouter = Router();

projectsRouter.use(requireAuth);

const createProjectSchema = z.object({
  organizationId: z.string().uuid(),
  name: z.string().min(1).max(100),
  platform: z.enum(["javascript", "node"]).default("javascript"),
});

projectsRouter.post(
  "/",
  validate(createProjectSchema),
  projectsController.create,
);
projectsRouter.get("/", projectsController.list);
projectsRouter.get("/:projectId", projectsController.get);
projectsRouter.delete("/:projectId", projectsController.remove);
