import type { AdminAuthRepository, AdminSession } from "../services/adminAuthService.js";
import type { PrismaClientLike } from "./prismaTypes.js";

export class PrismaAdminAuthRepository implements AdminAuthRepository {
  constructor(private readonly prisma: PrismaClientLike) {}

  async findAdminByUsername(username: string) {
    const row = await this.prisma.adminAccount.findUnique({ where: { username }, select: { id: true, username: true, passwordHash: true } });
    return row ?? null;
  }

  async findAdminById(id: string) {
    const row = await this.prisma.adminAccount.findUnique({ where: { id }, select: { id: true, username: true, passwordHash: true } });
    return row ?? null;
  }

  async updateAdminUsername(id: string, username: string) {
    const row = await this.prisma.adminAccount.update({ where: { id }, data: { username }, select: { id: true, username: true } });
    return row;
  }

  async updateAdminPasswordAndRevokeOtherSessions(id: string, passwordHash: string, exceptTokenHash: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.adminAccount.update({ where: { id }, data: { passwordHash }, select: { id: true } });
      await tx.adminSession.deleteMany({ where: { adminId: id, tokenHash: { not: exceptTokenHash } } });
    });
  }

  async createAdminIfEmpty(username: string, passwordHash: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // Serialize bootstrap attempts across processes. The unique username constraint
      // remains an independent last line of defense.
      await tx.$queryRaw`WITH lock AS MATERIALIZED (SELECT pg_advisory_xact_lock(728341922)) SELECT 1::integer FROM lock`;
      const existing = await tx.adminAccount.findFirst({ select: { id: true } });
      if (existing) return false;
      await tx.adminAccount.create({ data: { username, passwordHash } });
      return true;
    });
  }

  async createSession(input: Omit<AdminSession, "id">): Promise<void> {
    await this.prisma.adminSession.create({ data: input });
  }

  async findSessionByTokenHash(tokenHash: string) {
    return this.prisma.adminSession.findUnique({
      where: { tokenHash },
      include: { admin: { select: { id: true, username: true } } },
    });
  }

  async deleteSessionByTokenHash(tokenHash: string): Promise<void> {
    await this.prisma.adminSession.deleteMany({ where: { tokenHash } });
  }

  async deleteExpiredSessions(now: Date): Promise<void> {
    await this.prisma.adminSession.deleteMany({ where: { expiresAt: { lte: now } } });
  }
}
