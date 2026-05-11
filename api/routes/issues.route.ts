import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { validate } from "../middleware/validate";
import * as issuesController from "../controllers/issues.controller";

export const issuesRouter = Router();

issuesRouter.use(requireAuth);

const updateStatusSchema = z.object({
  status: z.enum(["OPEN", "RESOLVED", "IGNORED"]),
});

issuesRouter.get("/", issuesController.list);
issuesRouter.get("/:issueId", issuesController.get);
issuesRouter.patch(
  "/:issueId",
  validate(updateStatusSchema),
  issuesController.updateStatus,
);
