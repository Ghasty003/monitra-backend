import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import * as eventsController from "../controllers/events.controller";

export const eventsRouter = Router();

eventsRouter.use(requireAuth);

eventsRouter.get("/", eventsController.list);
eventsRouter.get("/:eventId", eventsController.get);
