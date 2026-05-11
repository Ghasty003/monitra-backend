import { prisma } from "./prisma";

async function seed() {
  // 1. Create organization
  const org = await prisma.organization.create({
    data: {
      name: "Test Org",
      slug: "test-org",
    },
  });

  // 2. Create user
  const user = await prisma.user.create({
    data: {
      email: "test@monitra.io",
      name: "Test User",
      password_hash: "not-a-real-hash-yet",
    },
  });

  // 3. Add user to org as owner
  await prisma.membership.create({
    data: {
      user_id: user.id,
      organization_id: org.id,
      role: "OWNER",
    },
  });

  // 4. Create project — public_key is auto-generated (uuid) by Prisma default
  const project = await prisma.project.create({
    data: {
      organization_id: org.id,
      name: "Test App",
      slug: "test-app",
      platform: "javascript",
    },
  });

  console.log("\n✅ Seed complete\n");
  console.log("Project ID: ", project.id);
  console.log("Public Key: ", project.public_key);
  console.log("\nYour DSN:");
  console.log(`https://${project.public_key}@localhost:3001/${project.id}`);
  console.log("\nTest command:");
  console.log(
    `node -e "import('./dist/index.js').then(({ default: Monitra }) => { Monitra.init({ dsn: 'https://${project.public_key}@localhost:3001/${project.id}', debug: true }); Monitra.captureException(new Error('hello from monitra')); });"`,
  );
}

seed()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
