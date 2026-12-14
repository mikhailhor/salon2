import type { PrismaClientLike } from "../../src/repositories/prismaTypes.js";

export function fakeImportPrisma(seed: Record<string, any[]> = {}) {
  const names = ["categories", "services", "customers", "specialists", "bookings", "history", "lookbook", "media", "sections", "notifications", "logs", "imports", "siteConfig", "sitePhones", "siteSocials", "salonSettings", "hero", "holidays", "usages", "credentials"];
  const db: Record<string, any> = Object.fromEntries(names.map((name) => [name, structuredClone(seed[name] ?? [])]));
  const equal = (left: any, right: any) => left instanceof Date && right instanceof Date ? left.getTime() === right.getTime() : left === right;
  const matches = (row: any, condition: any) => Object.entries(condition ?? {}).every(([key, filter]: [string, any]) => {
    if (Array.isArray(filter?.in)) return filter.in.some((value: any) => equal(value, row[key]));
    return equal(filter, row[key]);
  });
  const delegate = (name: string) => ({
    findUnique: async ({ where }: any) => db[name].find((row: any) => matches(row, where)) ?? null,
    findMany: async ({ where }: any = {}) => {
      if (where?.OR) return db[name].filter((row: any) => where.OR.some((condition: any) => matches(row, condition)));
      if (where && Object.keys(where).length) return db[name].filter((row: any) => matches(row, where));
      return [...db[name]];
    },
    create: async ({ data }: any) => {
      if (db[name].some((row: any) => (data.id !== undefined && row.id === data.id) || (name === "imports" && row.backupSha256 === data.backupSha256) || (name === "sections" && row.key === data.key))) throw Object.assign(new Error("duplicate"), { code: "P2002" });
      const row = structuredClone(data); db[name].push(row);
      if (name === "customers" && data.credential?.create) db.credentials.push({ customerId: data.id, ...structuredClone(data.credential.create) });
      return row;
    },
    update: async ({ where, data }: any) => { const row = db[name].find((item: any) => matches(item, where)); if (!row) throw new Error("not found"); Object.assign(row, structuredClone(data)); return row; },
    createMany: async ({ data }: any) => { for (const row of data) await delegate(name).create({ data: row }); return { count: data.length }; },
  });
  const prisma: any = {
    serviceCategory: delegate("categories"), legacyService: delegate("services"), customerProfile: delegate("customers"), customerCredential: delegate("credentials"), specialist: delegate("specialists"),
    booking: delegate("bookings"), customerServiceHistory: delegate("history"), lookbookEntry: delegate("lookbook"), mediaAsset: delegate("media"),
    cmsSection: delegate("sections"), mediaUsage: delegate("usages"), customerNotification: delegate("notifications"), activityLog: delegate("logs"), browserDataImport: delegate("imports"),
    siteConfiguration: delegate("siteConfig"), sitePhone: delegate("sitePhones"), siteSocialLink: delegate("siteSocials"), salonSettings: delegate("salonSettings"), cmsHero: delegate("hero"), holiday: delegate("holidays"),
    $queryRaw: async () => [],
    $transaction: async (callback: (tx: any) => Promise<unknown>) => {
      const before = structuredClone(db);
      try { return await callback(prisma); }
      catch (error) { for (const name of names) db[name] = before[name]; throw error; }
    },
  };
  return { prisma: prisma as PrismaClientLike, db };
}
