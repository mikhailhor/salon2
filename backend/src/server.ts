import { buildApp } from "./app.js";
import { createPrismaClient } from "./db.js";
import { PrismaSalonRepository } from "./repositories/prismaSalonRepository.js";
import { SalonService } from "./services/salonService.js";

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("PORT must be an integer between 1 and 65535");

const prisma = await createPrismaClient();
const repository = new PrismaSalonRepository(prisma);
const salonService = new SalonService(repository);
const app = buildApp(salonService, { logger: true });

async function shutdown(signal: string) {
  app.log.info({ signal }, "Shutting down");
  await app.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error({ err: error }, "Failed to start backend");
  await prisma.$disconnect();
  process.exitCode = 1;
}
