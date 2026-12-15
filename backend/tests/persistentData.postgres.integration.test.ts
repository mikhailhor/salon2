import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import test from "node:test";
import { buildApp } from "../src/app.js";
import { createPrismaClient } from "../src/db.js";
import type { PrismaClientLike } from "../src/repositories/prismaTypes.js";
import { PrismaAdminAuthRepository } from "../src/repositories/prismaAdminAuthRepository.js";
import { AdminAuthService } from "../src/services/adminAuthService.js";
import { CustomerAuthService } from "../src/services/customerAuthService.js";
import { LocalMediaStorageService } from "../src/services/mediaStorageService.js";
import { PersistentDataService } from "../src/services/persistentDataService.js";
import { SalonService } from "../src/services/salonService.js";

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const origin = "https://ci.salon.invalid";
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(32, 0x31)]);

test("PostgreSQL customer accounts, history privacy, CMS/Lookbook media dependencies, and atomic visibility", { skip: !testDatabaseUrl }, async (t) => {
  const prisma = await createPrismaClient(testDatabaseUrl!) as PrismaClientLike;
  const suffix = randomUUID();
  const adminUsername = `ci-media-${suffix}`;
  const password = `Ci-${randomBytes(24).toString("hex")}!`;
  const categoryId = `ci-category-${suffix}`;
  const sectionKey = `ci-section-${suffix}`;
  const customerIds: string[] = [];
  const mediaIds: string[] = [];
  const historyIds: string[] = [];
  const lookbookIds: string[] = [];
  const sectionIds: string[] = [];
  let adminId: string | undefined;
  let directory: string | undefined;
  let app: ReturnType<typeof buildApp> | undefined;

  t.after(async () => {
    await app?.close();
    if (adminId) await prisma.activityLog.deleteMany({ where: { actorAdminId: adminId } });
    await prisma.mediaUsage.deleteMany({ where: { mediaId: { in: mediaIds } } });
    if (historyIds.length) await prisma.customerServiceHistory.deleteMany({ where: { id: { in: historyIds } } });
    if (lookbookIds.length) await prisma.lookbookEntry.deleteMany({ where: { id: { in: lookbookIds } } });
    if (sectionIds.length) await prisma.cmsSection.deleteMany({ where: { id: { in: sectionIds } } });
    if (mediaIds.length) await prisma.mediaAsset.deleteMany({ where: { id: { in: mediaIds } } });
    if (customerIds.length) {
      await prisma.customerSession.deleteMany({ where: { customerId: { in: customerIds } } });
      await prisma.customerProfile.deleteMany({ where: { id: { in: customerIds } } });
    }
    await prisma.serviceCategory.deleteMany({ where: { id: categoryId } });
    if (adminId) await prisma.adminAccount.deleteMany({ where: { id: adminId } });
    await prisma.$disconnect();
    if (directory) await rm(directory, { recursive: true, force: true });
  });

  directory = await mkdtemp(join(tmpdir(), "salon-pg-media-"));
  const storage = new LocalMediaStorageService(directory);
  const data = new PersistentDataService(prisma, storage);
  const adminAuth = new AdminAuthService(new PrismaAdminAuthRepository(prisma));
  const customerAuth = new CustomerAuthService(prisma);
  assert.equal(await adminAuth.bootstrap(adminUsername, password), true, "PostgreSQL administrator bootstrap must succeed");
  adminId = (await prisma.adminAccount.findUnique({ where: { username: adminUsername }, select: { id: true } }))?.id;
  assert.ok(adminId);
  app = buildApp(new SalonService({} as never), {
    adminAuth, customerAuth, persistentData: data,
    allowedAdminOrigins: [origin], allowedCustomerOrigins: [origin], production: true,
  });
  await app.ready();

  await prisma.serviceCategory.create({ data: { id: categoryId, slug: categoryId, nameFa: "CI Test Category", nameEn: "CI Test Category" } });
  const adminLogin = await app.inject({ method: "POST", url: "/api/admin/auth/login", headers: { origin }, payload: { username: adminUsername, password } });
  assert.equal(adminLogin.statusCode, 200, "admin login must authenticate the PostgreSQL fixture");
  const adminCookie = (adminLogin.headers["set-cookie"] as string).split(";")[0];
  const adminCsrf = adminLogin.json().data.csrfToken as string;

  const customerPassword = `Customer-${randomBytes(24).toString("hex")}!`;
  const phoneBase = Number(randomBytes(4).readUInt32BE(0) % 10_000_000).toString().padStart(7, "0");
  const firstPhone = `+1212555${phoneBase}`;
  const secondPhone = `+1212555${(Number(phoneBase) + 1).toString().padStart(7, "0")}`;
  const registerCustomer = async (phone: string, fullName: string) => {
    const response = await app!.inject({ method: "POST", url: "/api/customer/auth/register", headers: { origin }, payload: { fullName, phone, password: customerPassword } });
    assert.equal(response.statusCode, 201);
    const customerId = response.json().data.customer.id as string;
    customerIds.push(customerId);
    const cookie = (response.headers["set-cookie"] as string).split(";")[0];
    const session = await app!.inject({ method: "GET", url: "/api/customer/auth/session", headers: { cookie } });
    assert.equal(session.statusCode, 200, "registered customer session must persist in PostgreSQL");
    assert.equal(session.json().data.customer.id, customerId);
    return { customerId, cookie };
  };
  const first = await registerCustomer(firstPhone, "CI Customer One");
  const second = await registerCustomer(secondPhone, "CI Customer Two");
  const firstLogin = await app.inject({ method: "POST", url: "/api/customer/auth/login", headers: { origin }, payload: { identifier: firstPhone, password: customerPassword } });
  assert.equal(firstLogin.statusCode, 200, "customer login must authenticate the persisted account");
  const firstLoginCookie = (firstLogin.headers["set-cookie"] as string).split(";")[0];

  const upload = async (filename: string, isPublic: boolean) => {
    const result = await data.uploadMedia({ bytes: jpeg, mimeType: "image/jpeg", filename, isPublic }, adminId!);
    mediaIds.push(result.id);
    return result.id;
  };
  const historyImage = await upload("history.jpg", false);
  const formerlyPublicImage = await upload("formerly-public.jpg", true);
  const cmsImage = await upload("cms.jpg", true);

  // The same persistent history row is visible only to its customer; the public media route never serves it.
  const historyResponse = await app.inject({
    method: "POST", url: `/api/admin/customers/${first.customerId}/history`, headers: { origin, cookie: adminCookie, "x-csrf-token": adminCsrf },
    payload: { categoryId, date: "2036-04-10", jalaliDate: "1415/01/21", specialistName: "CI stylist", serviceName: "CI service", beforeMediaId: historyImage },
  });
  assert.equal(historyResponse.statusCode, 201);
  const historyId = historyResponse.json().data.id as string;
  historyIds.push(historyId);
  const firstHistory = await app.inject({ method: "GET", url: "/api/customer/history", headers: { cookie: first.cookie } });
  const secondHistory = await app.inject({ method: "GET", url: "/api/customer/history", headers: { cookie: second.cookie } });
  assert.equal(firstHistory.statusCode, 200, "the history owner must read their PostgreSQL history");
  assert.equal(firstHistory.json().data[0].id, historyId);
  assert.equal(secondHistory.statusCode, 200, "other customers must receive an empty history response");
  assert.equal(secondHistory.json().data.length, 0);
  const ownerImage = await app.inject({ method: "GET", url: `/api/customer/history/${historyId}/media/before`, headers: { cookie: firstLoginCookie } });
  assert.equal(ownerImage.statusCode, 200, "history owner must be able to retrieve private media");
  assert.equal(ownerImage.rawPayload.equals(jpeg), true, "history media response must preserve the exact uploaded bytes");
  assert.equal((await app.inject({ method: "GET", url: `/api/customer/history/${historyId}/media/before`, headers: { cookie: second.cookie } })).statusCode, 404);
  assert.equal((await app.inject({ method: "GET", url: `/api/media/${historyImage}` })).statusCode, 404);
  await assert.rejects(data.updateMedia(historyImage, { isPublic: true }, adminId!), (error: any) => error?.code === "CUSTOMER_HISTORY_MEDIA_PRIVATE");

  // Once public, an asset can never be repurposed as a private customer-history image.
  await data.updateMedia(formerlyPublicImage, { isPublic: false }, adminId!);
  await assert.rejects(data.createHistory(first.customerId, { categoryId, date: "2036-04-11", jalaliDate: "1415/01/22", specialistName: "CI stylist", serviceName: "CI service", afterMediaId: formerlyPublicImage }, adminId!), (error: any) => error?.code === "HISTORY_MEDIA_PRIVATE_REQUIRED");
  assert.equal(await prisma.customerServiceHistory.count({ where: { customerId: first.customerId } }), 1);
  assert.equal((await app.inject({ method: "GET", url: `/api/media/${formerlyPublicImage}` })).statusCode, 404);

  // CMS and Lookbook records hold public assets public, and CRUD leaves their references intact.
  const section = await data.createSection({ key: sectionKey, titleFa: "CI CMS", imageMediaId: cmsImage }, adminId!);
  sectionIds.push(section.id);
  assert.equal((await prisma.mediaUsage.count({ where: { mediaId: cmsImage, entityType: "cmsSection" } })), 1);
  await assert.rejects(data.updateMedia(cmsImage, { isPublic: false }, adminId!), (error: any) => error?.code === "MEDIA_VISIBILITY_IN_USE");
  const sectionUpdate = await data.updateSection(section.id, { titleFa: "CI CMS Updated" }, adminId!);
  assert.equal(sectionUpdate.imageMediaId, cmsImage);
  assert.equal((await data.listSections(false)).data.some((row) => row.id === section.id), true, "new CMS section must be visible in persisted section listings");
  const lookbook = await data.createLookbook({ titleFa: "CI Lookbook", categoryId, mediaType: "single", imageMediaId: cmsImage }, adminId!);
  lookbookIds.push(lookbook.id);
  assert.equal(await prisma.mediaUsage.count({ where: { mediaId: cmsImage, entityType: "lookbook" } }), 1);
  await assert.rejects(data.updateMedia(cmsImage, { isPublic: false }, adminId!), (error: any) => error?.code === "MEDIA_VISIBILITY_IN_USE");
  const lookbookUpdate = await data.updateLookbook(lookbook.id, { titleFa: "CI Lookbook Updated" }, adminId!);
  assert.equal(lookbookUpdate.imageMediaId, cmsImage);
  assert.equal((await data.listLookbook(false)).data.some((row) => row.id === lookbook.id), true, "new Lookbook entry must be visible in persisted Lookbook listings");
  const videoBytes = Buffer.concat([Buffer.alloc(4), Buffer.from("ftypisom"), Buffer.alloc(4)]);
  const videoAsset = await data.uploadMedia({ bytes: videoBytes, mimeType: "video/mp4", filename: "lookbook.mp4", isPublic: true }, adminId!);
  mediaIds.push(videoAsset.id);
  const videoLookbook = await data.createLookbook({ titleFa: "CI Lookbook Video", categoryId, mediaType: "video", videoMediaId: videoAsset.id }, adminId!);
  lookbookIds.push(videoLookbook.id);
  assert.equal((await prisma.mediaUsage.findFirst({ where: { mediaId: videoAsset.id, entityType: "lookbook", field: "video" } }))?.entityId, videoLookbook.id);
  const videoDto = (await data.listLookbook(false)).data.find((row) => row.id === videoLookbook.id);
  assert.equal(videoDto?.videoUrl, `/api/media/${videoAsset.id}?variant=compat-h264-8bit-v1`);
  await assert.rejects(data.updateMedia(videoAsset.id, { isPublic: false }, adminId!), (error: any) => error?.code === "MEDIA_VISIBILITY_IN_USE");
  assert.equal((await app.inject({ method: "GET", url: `/api/media/${cmsImage}` })).statusCode, 200, "public CMS media must still be served after visibility checks");
  await data.deleteLookbook(lookbook.id, adminId!);
  await data.deleteSection(section.id, adminId!);
  assert.equal(await prisma.mediaUsage.count({ where: { mediaId: cmsImage } }), 0);
  await data.updateMedia(cmsImage, { isPublic: false }, adminId!);
  assert.equal((await prisma.mediaAsset.findUnique({ where: { id: cmsImage }, select: { isPublic: true, everPublic: true } }))?.everPublic, true, "public history must remain monotonic after visibility revocation");

  // Competing visibility and CMS link writes serialize on the MediaAsset row: exactly one valid state commits.
  const raceImage = await upload("race.jpg", true);
  const raceKey = `${sectionKey}-race`;
  const race = await Promise.allSettled([
    data.updateMedia(raceImage, { isPublic: false }, adminId!),
    data.createSection({ key: raceKey, titleFa: "CI concurrent", imageMediaId: raceImage }, adminId!),
  ]);
  const fulfilled = race.filter((result) => result.status === "fulfilled").length;
  assert.equal(fulfilled, 1, "exactly one concurrent visibility/link mutation must commit");
  const racedSection = await prisma.cmsSection.findUnique({ where: { key: raceKey }, select: { id: true, imageMediaId: true } });
  const racedAsset = await prisma.mediaAsset.findUnique({ where: { id: raceImage }, select: { isPublic: true } });
  if (racedSection) {
    sectionIds.push(racedSection.id);
    assert.equal(racedSection.imageMediaId, raceImage);
    assert.equal(racedAsset?.isPublic, true, "a committed CMS relation must keep the referenced media public");
  } else {
    assert.equal(racedAsset?.isPublic, false, "a committed visibility downgrade must not leave a CMS relation");
  }

  // DB-level marker is monotonic for public-to-private transitions and remains false for never-public history media.
  assert.equal((await prisma.mediaAsset.findUnique({ where: { id: formerlyPublicImage }, select: { isPublic: true, everPublic: true } }))?.everPublic, true, "everPublic must remain true after the asset is made private");
  assert.equal((await prisma.mediaAsset.findUnique({ where: { id: historyImage }, select: { isPublic: true, everPublic: true } }))?.everPublic, false, "history-only media must never be marked public");
});
