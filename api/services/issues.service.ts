import { prisma } from "../../lib/prisma";
import { AppError } from "./auth.service";

// -------------------------------------------------------
// Issues Service
// -------------------------------------------------------

type IssueStatus = "OPEN" | "RESOLVED" | "IGNORED" | "REGRESSED";
type EventLevel = "FATAL" | "ERROR" | "WARNING" | "INFO" | "DEBUG";

// Confirm user has access to the project via org membership
async function assertProjectAccess(userId: string, projectId: string) {
  const membership = await prisma.membership.findFirst({
    where: {
      user_id: userId,
      organization: { projects: { some: { id: projectId } } },
    },
  });
  if (!membership) throw new AppError("Access denied", 403);
}

// -------------------------------------------------------
// listIssues
// -------------------------------------------------------

interface ListIssuesInput {
  userId: string;
  projectId: string;
  status?: IssueStatus;
  level?: EventLevel;
  page: number;
  limit: number;
}

export async function listIssues(input: ListIssuesInput) {
  const { userId, projectId, status, level, page, limit } = input;

  await assertProjectAccess(userId, projectId);

  const where = {
    project_id: projectId,
    status: status ?? ("OPEN" as IssueStatus),
    ...(level ? { level } : {}),
  };

  const [issues, total] = await Promise.all([
    prisma.issue.findMany({
      where,
      orderBy: { last_seen: "desc" },
      skip: (page - 1) * limit,
      take: limit,
      select: {
        id: true,
        title: true,
        culprit: true,
        level: true,
        status: true,
        event_count: true,
        user_count: true,
        first_seen: true,
        last_seen: true,
      },
    }),
    prisma.issue.count({ where }),
  ]);

  return {
    issues,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}

// -------------------------------------------------------
// getIssue
// -------------------------------------------------------

export async function getIssue(userId: string, issueId: string) {
  const issue = await prisma.issue.findUnique({
    where: { id: issueId },
    include: {
      project: { select: { id: true, name: true } },
      events: {
        orderBy: { timestamp: "desc" },
        take: 10,
        select: {
          id: true,
          level: true,
          timestamp: true,
          environment: true,
          release: true,
        },
      },
    },
  });

  if (!issue) throw new AppError("Issue not found", 404);

  await assertProjectAccess(userId, issue.project_id);

  return issue;
}

// -------------------------------------------------------
// updateIssueStatus
// -------------------------------------------------------

export async function updateIssueStatus(
  userId: string,
  issueId: string,
  status: "OPEN" | "RESOLVED" | "IGNORED",
) {
  const issue = await prisma.issue.findUnique({ where: { id: issueId } });
  if (!issue) throw new AppError("Issue not found", 404);

  await assertProjectAccess(userId, issue.project_id);

  const updated = await prisma.issue.update({
    where: { id: issue.id },
    data: { status },
  });

  return { id: updated.id, status: updated.status };
}
