import { prisma } from "../../lib/prisma";
import { AppError } from "./auth.service";

// -------------------------------------------------------
// Events Service
// -------------------------------------------------------

async function assertEventAccess(userId: string, issueId: string) {
  const issue = await prisma.issue.findUnique({
    where: { id: issueId },
    select: { project_id: true },
  });

  if (!issue) throw new AppError("Issue not found", 404);

  const membership = await prisma.membership.findFirst({
    where: {
      user_id: userId,
      organization: { projects: { some: { id: issue.project_id } } },
    },
  });

  if (!membership) throw new AppError("Access denied", 403);
}

// -------------------------------------------------------
// listEvents
// -------------------------------------------------------

interface ListEventsInput {
  userId: string;
  issueId: string;
  page: number;
  limit: number;
}

export async function listEvents(input: ListEventsInput) {
  const { userId, issueId, page, limit } = input;

  await assertEventAccess(userId, issueId);

  const [events, total] = await Promise.all([
    prisma.event.findMany({
      where: { issue_id: issueId },
      orderBy: { timestamp: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        level: true,
        timestamp: true,
        environment: true,
        release: true,
        error_type: true,
        error_value: true,
        sdk_name: true,
        sdk_version: true,
      },
    }),
    prisma.event.count({ where: { issue_id: issueId } }),
  ]);

  return {
    events,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

// -------------------------------------------------------
// getEvent
// -------------------------------------------------------

export async function getEvent(userId: string, eventId: string) {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    include: {
      issue: {
        select: { id: true, title: true, status: true, fingerprint: true },
      },
    },
  });

  if (!event) throw new AppError("Event not found", 404);

  await assertEventAccess(userId, event.issue_id);

  return event;
}
