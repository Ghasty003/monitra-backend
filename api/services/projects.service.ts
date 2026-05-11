import { prisma } from "../../lib/prisma";
import { AppError } from "./auth.service";

// -------------------------------------------------------
// Projects Service
// -------------------------------------------------------

const INGESTION_URL = process.env.INGESTION_URL ?? "http://localhost:3001";

function buildDSN(publicKey: string, projectId: string): string {
  return `${INGESTION_URL.replace(/\/$/, "")}/${projectId}?key=${publicKey}`;
}

// Returns all org IDs a user belongs to.
// Used to enforce access control across project routes.
async function getUserOrgIds(userId: string): Promise<string[]> {
  const memberships = await prisma.membership.findMany({
    where: { user_id: userId },
    select: { organization_id: true },
  });
  return memberships.map((m) => m.organization_id);
}

// -------------------------------------------------------
// createProject
// -------------------------------------------------------

interface CreateProjectInput {
  userId: string;
  organizationId: string;
  name: string;
  platform: "javascript" | "node";
}

export async function createProject(input: CreateProjectInput) {
  const { userId, organizationId, name, platform } = input;

  const orgIds = await getUserOrgIds(userId);
  if (!orgIds.includes(organizationId)) {
    throw new AppError("You do not have access to this organization", 403);
  }

  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

  const existing = await prisma.project.findUnique({
    where: { organization_id_slug: { organization_id: organizationId, slug } },
  });

  if (existing) {
    throw new AppError(
      "A project with this name already exists in your organization",
      409,
    );
  }

  const project = await prisma.project.create({
    data: { organization_id: organizationId, name, slug, platform },
  });

  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    platform: project.platform,
    dsn: buildDSN(project.public_key, project.id),
    created_at: project.created_at,
  };
}

// -------------------------------------------------------
// listProjects
// -------------------------------------------------------

export async function listProjects(userId: string) {
  const orgIds = await getUserOrgIds(userId);

  const projects = await prisma.project.findMany({
    where: { organization_id: { in: orgIds } },
    select: {
      id: true,
      name: true,
      slug: true,
      platform: true,
      public_key: true,
      created_at: true,
      organization: { select: { id: true, name: true, slug: true } },
      _count: { select: { issues: { where: { status: "OPEN" } } } },
    },
    orderBy: { created_at: "desc" },
  });

  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    slug: p.slug,
    platform: p.platform,
    dsn: buildDSN(p.public_key, p.id),
    organization: p.organization,
    open_issues: p._count.issues,
    created_at: p.created_at,
  }));
}

// -------------------------------------------------------
// getProject
// -------------------------------------------------------

export async function getProject(userId: string, projectId: string) {
  const orgIds = await getUserOrgIds(userId);

  const project = await prisma.project.findFirst({
    where: { id: projectId, organization_id: { in: orgIds } },
    include: {
      organization: { select: { id: true, name: true, slug: true } },
      _count: {
        select: {
          issues: { where: { status: "OPEN" } },
          events: true,
        },
      },
    },
  });

  if (!project) throw new AppError("Project not found", 404);

  return {
    id: project.id,
    name: project.name,
    slug: project.slug,
    platform: project.platform,
    environment: project.environment,
    dsn: buildDSN(project.public_key, project.id),
    organization: project.organization,
    stats: {
      open_issues: project._count.issues,
      total_events: project._count.events,
    },
    created_at: project.created_at,
  };
}

// -------------------------------------------------------
// deleteProject
// -------------------------------------------------------

export async function deleteProject(userId: string, projectId: string) {
  const orgIds = await getUserOrgIds(userId);

  const project = await prisma.project.findFirst({
    where: { id: projectId, organization_id: { in: orgIds } },
  });

  if (!project) throw new AppError("Project not found", 404);

  await prisma.project.delete({ where: { id: project.id } });
}
