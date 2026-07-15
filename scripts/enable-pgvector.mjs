import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('Enabling pgvector extension on Neon...');
  await prisma.$executeRawUnsafe('CREATE EXTENSION IF NOT EXISTS vector;');
  console.log('pgvector extension enabled.');

  // Create IVFFlat index for cosine similarity (built after data exists ideally,
  // but the index will still work with an empty table).
  // We create the tables via prisma migrate; index is added here to speed up search.
  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
