// A narrow structural interface keeps domain/service compilation independent of
// generated Prisma artifacts. `db:generate` creates the runtime client from schema.prisma.
export interface PrismaDelegate {
  findMany(args?: any): Promise<any[]>;
  findUnique(args: any): Promise<any | null>;
  findFirst(args: any): Promise<any | null>;
  create(args: any): Promise<any>;
  update(args: any): Promise<any>;
  delete(args: any): Promise<any>;
  updateMany(args: any): Promise<{ count: number }>;
  createMany(args: any): Promise<{ count: number }>;
  deleteMany(args: any): Promise<{ count: number }>;
  count(args?: any): Promise<number>;
  aggregate(args: any): Promise<any>;
  groupBy(args: any): Promise<any[]>;
  upsert(args: any): Promise<any>;
}

export interface PrismaClientLike {
  serviceCategory: PrismaDelegate;
  legacyService: PrismaDelegate;
  specialist: PrismaDelegate;
  specialistCategory: PrismaDelegate;
  workingHour: PrismaDelegate;
  workingBreak: PrismaDelegate;
  specialistDayOff: PrismaDelegate;
  holiday: PrismaDelegate;
  salonSettings: PrismaDelegate;
  paymentCardSettings: PrismaDelegate;
  paymentSubmission: PrismaDelegate;
  guestPaymentAccess: PrismaDelegate;
  booking: PrismaDelegate;
  adminAccount: PrismaDelegate;
  adminSession: PrismaDelegate;
  customerProfile: PrismaDelegate;
  customerCredential: PrismaDelegate;
  customerSession: PrismaDelegate;
  customerPreference: PrismaDelegate;
  customerServiceHistory: PrismaDelegate;
  customerNotification: PrismaDelegate;
  siteConfiguration: PrismaDelegate;
  sitePhone: PrismaDelegate;
  siteSocialLink: PrismaDelegate;
  cmsSection: PrismaDelegate;
  cmsHero: PrismaDelegate;
  lookbookEntry: PrismaDelegate;
  mediaAsset: PrismaDelegate;
  mediaUsage: PrismaDelegate;
  activityLog: PrismaDelegate;
  browserDataImport: PrismaDelegate;
  mediaRecoveryImport: PrismaDelegate;
  quarantinedMediaAsset: PrismaDelegate;
  $queryRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<unknown>;
  $executeRaw(strings: TemplateStringsArray, ...values: unknown[]): Promise<number>;
  $transaction<T>(
    callback: (transaction: PrismaClientLike) => Promise<T>,
    options?: { maxWait?: number; timeout?: number; isolationLevel?: string },
  ): Promise<T>;
  $disconnect(): Promise<void>;
}
