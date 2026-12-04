import { NextRequest, NextResponse } from "next/server";
import { hasProspecAdminSession } from "@/lib/admin-session";
import { hasProspecGrowthSession } from "@/lib/growth-session";
import { getProspecAdminDb } from "@/lib/firebase/admin";

export const runtime = "nodejs";


export async function GET(request: NextRequest) {
  const owner = await hasProspecAdminSession(request);
  const growth = !owner && await hasProspecGrowthSession(request);
  if (!owner && !growth) return NextResponse.json({ error: "Authorised workspace session required." }, { status: 401 });
  try {
    const adminDb = getProspecAdminDb();
    const storefrontRef = adminDb.collection("prospecPublic").doc("storefront");
    const [storefront, enquiries] = await Promise.all([
      storefrontRef.get(),
      adminDb.collection("prospecEnquiries").orderBy("createdAt", "desc").limit(500).get(),
    ]);
    return NextResponse.json({
      storefront: storefront.exists ? (growth ? Object.fromEntries(Object.entries(storefront.data() || {}).filter(([key]) => key !== "specials")) : storefront.data()) : null,
      enquiries: enquiries.docs.map(doc => {
        const record = doc.data();
        if (owner) return { id: doc.id, ...record };
        const items = Array.isArray(record.serviceItems) ? record.serviceItems.map((item: Record<string, unknown>) => ({ id: item.id, name: item.name })) : [];
        return {
          id: doc.id,
          serviceId: typeof record.serviceId === "string" ? record.serviceId : "",
          serviceName: typeof record.serviceName === "string" ? record.serviceName : "",
          serviceItems: items,
          status: typeof record.status === "string" ? record.status : "New request",
          createdAt: typeof record.createdAt === "string" ? record.createdAt : "",
          customerName: "Customer",
          email: "growth-desk@restricted.invalid",
          price: 0,
          paidAmount: 0,
        };
      }),
    });
  } catch {
    return NextResponse.json({ error: "Owner workspace data is temporarily unavailable. Check Firebase Admin configuration." }, { status: 503 });
  }
}

export async function PUT(request: NextRequest) {
  const owner = await hasProspecAdminSession(request);
  const growth = !owner && await hasProspecGrowthSession(request);
  if (!owner && !growth) return NextResponse.json({ error: "Authorised workspace session required." }, { status: 401 });
  try {
    const adminDb = getProspecAdminDb();
    const body = await request.json() as Record<string, unknown>;
    if (body.action === "storefront" && body.storefront && typeof body.storefront === "object") {
      if (growth && typeof body.division !== "string") return NextResponse.json({ error: "Select a working division before publishing." }, { status: 400 });
      const value = body.storefront as Record<string, unknown>;
      const services = Array.isArray(value.services) ? value.services.slice(0, 200) : [];
      const existingSnapshot = await adminDb.collection("prospecPublic").doc("storefront").get();
      const existingData = existingSnapshot.data() || {};
      const existingServices = Array.isArray(existingData.services) ? existingData.services as Record<string, unknown>[] : [];
      const division = typeof body.division === "string" ? body.division : "";
      const allowedDivisions = ["Prospec AG", "Prospec Supplies", "Prospec NFC", "Prospec AG Printing"];
      if (growth && !allowedDivisions.includes(division)) return NextResponse.json({ error: "That division is not available to Growth Desk." }, { status: 403 });
      if (growth) {
        const existingSpecials = Array.isArray(existingData.specials) ? existingData.specials as Record<string, unknown>[] : [];
        const submittedServiceIds = new Set(services.filter(item => item && typeof item === "object" && typeof item.id === "string").map(item => String(item.id)));
        if (existingSpecials.some(item => typeof item.serviceId === "string" && !submittedServiceIds.has(item.serviceId))) return NextResponse.json({ error: "An offering with an owner-managed Special cannot be removed by Growth Desk. Ask the owner to archive its Special first." }, { status: 403 });
        const existingOutsideDivision = existingServices.filter(item => item.industry !== division);
        const submittedOutsideDivision = services.filter(item => item.industry !== division);
        if (JSON.stringify(existingOutsideDivision) !== JSON.stringify(submittedOutsideDivision)) return NextResponse.json({ error: "Growth Desk can only change catalogue items in the selected division." }, { status: 403 });
        if (services.some(item => !item || typeof item !== "object" || typeof item.id !== "string" || typeof item.industry !== "string")) return NextResponse.json({ error: "Invalid catalogue item." }, { status: 400 });
      }
      const rawSpecials = growth ? (Array.isArray(existingData.specials) ? existingData.specials : []) : (Array.isArray(value.specials) ? value.specials : []);
      if (!growth && rawSpecials.length > 200) return NextResponse.json({ error: "Too many Specials. Keep the active promotion register to 200 records or fewer." }, { status: 400 });
      const allowedSpecialStatuses = ["Draft", "Scheduled", "Published", "Paused", "Archived"];
      const validServices = new Map(services.filter(item => item && typeof item === "object" && typeof item.id === "string").map(item => [String(item.id), item]));
      const specials: Record<string, unknown>[] = [];
      for (const candidate of rawSpecials) {
        if (!candidate || typeof candidate !== "object") return NextResponse.json({ error: "Invalid Special record." }, { status: 400 });
        const item = candidate as Record<string, unknown>;
        const service = typeof item.serviceId === "string" ? validServices.get(item.serviceId) : undefined;
        const regular = item.regularPrice;
        const special = item.specialPrice;
        const startAt = item.startAt;
        const endAt = item.endAt;
        if (typeof item.id !== "string" || !/^[a-z0-9-]{3,100}$/i.test(item.id) || !service || typeof service.industry !== "string" || typeof service.price !== "number" || !Number.isFinite(service.price) || service.price <= 0 || item.division !== service.industry || typeof regular !== "number" || !Number.isFinite(regular) || regular <= 0 || typeof special !== "number" || !Number.isFinite(special) || special <= 0 || special >= regular || !allowedSpecialStatuses.includes(String(item.status))) return NextResponse.json({ error: "A Special has an invalid offering, division, price or status." }, { status: 400 });
        const startTime = typeof startAt === "string" && startAt ? Date.parse(startAt) : null;
        const endTime = typeof endAt === "string" && endAt ? Date.parse(endAt) : null;
        if ((startAt && (typeof startAt !== "string" || !Number.isFinite(startTime))) || (endAt && (typeof endAt !== "string" || !Number.isFinite(endTime))) || (startTime !== null && endTime !== null && endTime <= startTime) || (item.status === "Scheduled" && startTime === null)) return NextResponse.json({ error: "A Special has an invalid start or expiry date. Scheduled Specials need a valid start date." }, { status: 400 });
        specials.push({ id: item.id, serviceId: item.serviceId, division: item.division, regularPrice: regular, specialPrice: special, ...(startTime !== null ? { startAt } : {}), ...(endTime !== null ? { endAt } : {}), status: item.status, createdAt: typeof item.createdAt === "string" ? item.createdAt.slice(0, 40) : new Date().toISOString(), updatedAt: typeof item.updatedAt === "string" ? item.updatedAt.slice(0, 40) : new Date().toISOString() });
      }
      for (let index = 0; index < specials.length; index += 1) {
        const current = specials[index];
        if (current.status !== "Published" && current.status !== "Scheduled") continue;
        const currentStart = typeof current.startAt === "string" ? Date.parse(current.startAt) : Number.NEGATIVE_INFINITY;
        const currentEnd = typeof current.endAt === "string" ? Date.parse(current.endAt) : Number.POSITIVE_INFINITY;
        for (let otherIndex = index + 1; otherIndex < specials.length; otherIndex += 1) {
          const other = specials[otherIndex];
          if (other.serviceId !== current.serviceId || (other.status !== "Published" && other.status !== "Scheduled")) continue;
          const otherStart = typeof other.startAt === "string" ? Date.parse(other.startAt) : Number.NEGATIVE_INFINITY;
          const otherEnd = typeof other.endAt === "string" ? Date.parse(other.endAt) : Number.POSITIVE_INFINITY;
          if (currentStart <= otherEnd && otherStart <= currentEnd) return NextResponse.json({ error: "Only one published or scheduled Special can cover an offering at a time. Pause, archive or change the dates of the overlapping promotion." }, { status: 400 });
        }
      }
      const rawBrand = !growth && value.storefrontBrand && typeof value.storefrontBrand === "object" ? value.storefrontBrand as Record<string, unknown> : existingData.storefrontBrand as Record<string, unknown> | undefined;
      const storefrontBrand = {
        heading: typeof rawBrand?.heading === "string" ? rawBrand.heading.slice(0, 80) : "PROSPEC GROUP / PITBULLS OF BRANDING",
        tagline: typeof rawBrand?.tagline === "string" ? rawBrand.tagline.slice(0, 120) : "We keep our noses in other people's business.",
        divisions: typeof rawBrand?.divisions === "string" ? rawBrand.divisions.slice(0, 180) : "PROSPEC AG · SUPPLIES · NFC · AG PRINTING",
        descriptor: typeof rawBrand?.descriptor === "string" ? rawBrand.descriptor.slice(0, 120) : "MARKETING · SOURCING · DIGITAL IDENTITY · PRINT",
      };
      const rawMedia = !growth && Array.isArray(value.storefrontMedia) ? value.storefrontMedia.slice(0, 6) : Array.isArray(existingData.storefrontMedia) ? existingData.storefrontMedia : [];
      const storefrontMedia = rawMedia.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && typeof (item as Record<string, unknown>).url === "string" && /^https:\/\//.test(String((item as Record<string, unknown>).url))).map((item, index) => ({ id: typeof item.id === "string" ? item.id.slice(0, 80) : "store-media-" + index, url: String(item.url).slice(0, 2000), type: item.type === "video" ? "video" : "image", alt: typeof item.alt === "string" ? item.alt.slice(0, 100) : "" }));
      const savedStorefront = {
        storefrontBrand,
        storefrontMedia,
        services,
        specials,
        availability: growth ? (existingData.availability === "limited" || existingData.availability === "unavailable" ? existingData.availability : "available") : ["available", "limited", "unavailable"].includes(String(value.availability)) ? value.availability : "available",
        announcement: typeof value.announcement === "string" ? value.announcement.slice(0, 2000) : "",
        announcementActive: value.announcementActive === true,
        announcementImage: typeof value.announcementImage === "string" ? value.announcementImage.slice(0, 2000) : "",
        rewardActive: value.rewardActive === true,
        rewardTitle: typeof value.rewardTitle === "string" ? value.rewardTitle.slice(0, 120) : "",
        rewardDescription: typeof value.rewardDescription === "string" ? value.rewardDescription.slice(0, 500) : "",
        rewardImage: typeof value.rewardImage === "string" && /^https:\/\//i.test(value.rewardImage) ? value.rewardImage.slice(0, 2000) : "",
        discountAmount: typeof value.discountAmount === "number" && Number.isFinite(value.discountAmount) && value.discountAmount >= 0 && value.discountAmount <= 5000 ? value.discountAmount : 0,
        receiptProfile: growth ? (existingData.receiptProfile || null) : value.receiptProfile && typeof value.receiptProfile === "object" ? {
          legalName: typeof (value.receiptProfile as Record<string, unknown>).legalName === "string" ? String((value.receiptProfile as Record<string, unknown>).legalName).slice(0, 120) : "Prospec Group",
          registration: typeof (value.receiptProfile as Record<string, unknown>).registration === "string" ? String((value.receiptProfile as Record<string, unknown>).registration).slice(0, 80) : "",
          address: typeof (value.receiptProfile as Record<string, unknown>).address === "string" ? String((value.receiptProfile as Record<string, unknown>).address).slice(0, 300) : "",
          footer: typeof (value.receiptProfile as Record<string, unknown>).footer === "string" ? String((value.receiptProfile as Record<string, unknown>).footer).slice(0, 500) : "Thank you for your business.",
        } : null,
        updatedAt: new Date().toISOString(),
      };
      const storefrontRef = adminDb.collection("prospecPublic").doc("storefront");
      await storefrontRef.set(savedStorefront, { merge: true });
      // Read the document back from Firestore. The owner UI only confirms a
      // publish after the persisted record (including media URLs) is verified.
      const persistedSnapshot = await storefrontRef.get();
      if (!persistedSnapshot.exists) {
        return NextResponse.json({ error: "The Store write completed but the saved document could not be read back." }, { status: 503 });
      }
      return NextResponse.json({ ok: true, storefront: persistedSnapshot.data() });
    }
    if (body.action === "enquiry" && typeof body.id === "string" && body.patch && typeof body.patch === "object") {
      if (growth) return NextResponse.json({ error: "Growth Desk does not have permission to edit customer jobs or finance records." }, { status: 403 });
      const patch = body.patch as Record<string, unknown>;
      const allowed = ["status", "statusUpdatedAt", "completedAt", "price", "requestedPrice", "quotedPrice", "quoteRequired", "messages", "paymentStatus", "paidAmount", "paidAt", "receiptNo", "paymentRecords"];
      const safe = Object.fromEntries(Object.entries(patch).filter(([key]) => allowed.includes(key)));
      for (const key of ["price", "quotedPrice", "paidAmount"] as const) {
        const value = safe[key];
        if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (key === "quotedPrice" && value === 0))) {
          return NextResponse.json({ error: "The request, quote or payment amount is invalid." }, { status: 400 });
        }
      }
      if (safe.status !== undefined && !["New request", "Reviewing", "Accepted", "In progress", "Completed", "Declined"].includes(String(safe.status))) {
        return NextResponse.json({ error: "That request status is not supported." }, { status: 400 });
      }
      if (safe.quoteRequired !== undefined && typeof safe.quoteRequired !== "boolean") {
        return NextResponse.json({ error: "The quote state is invalid." }, { status: 400 });
      }
      if (safe.paymentStatus !== undefined && !["Unpaid", "Partially paid", "Paid", "Partially paid (preview)", "Paid (preview)"].includes(String(safe.paymentStatus))) {
        return NextResponse.json({ error: "The payment status is invalid." }, { status: 400 });
      }
      if (safe.requestedPrice !== undefined && (typeof safe.requestedPrice !== "number" || !Number.isFinite(safe.requestedPrice) || safe.requestedPrice < 0)) {
        return NextResponse.json({ error: "The original requested amount must be a valid non-negative number." }, { status: 400 });
      }
      if (safe.paidAmount !== undefined && (typeof safe.paidAmount !== "number" || !Number.isFinite(safe.paidAmount) || safe.paidAmount < 0)) {
        return NextResponse.json({ error: "The recorded payment total must be a valid non-negative number." }, { status: 400 });
      }
      if (safe.paymentRecords !== undefined) {
        if (!Array.isArray(safe.paymentRecords) || safe.paymentRecords.length > 100) {
          return NextResponse.json({ error: "Payment history must contain no more than 100 valid records." }, { status: 400 });
        }
        const validPayments = safe.paymentRecords.every((candidate: unknown) => {
          if (!candidate || typeof candidate !== "object") return false;
          const payment = candidate as Record<string, unknown>;
          return typeof payment.id === "string" && /^[a-z0-9-]{6,100}$/i.test(payment.id)
            && typeof payment.amount === "number" && Number.isFinite(payment.amount) && payment.amount > 0
            && typeof payment.recordedAt === "string" && Number.isFinite(Date.parse(payment.recordedAt))
            && typeof payment.receiptNo === "string" && /^[a-z0-9-]{5,100}$/i.test(payment.receiptNo);
        });
        const paymentIds = (safe.paymentRecords as Record<string, unknown>[]).map(payment => String(payment.id));
        const historyTotal = (safe.paymentRecords as Record<string, unknown>[]).reduce((sum, payment) => sum + Number(payment.amount), 0);
        if (!validPayments || new Set(paymentIds).size !== paymentIds.length || (typeof safe.paidAmount === "number" && historyTotal > safe.paidAmount + 0.01)) {
          return NextResponse.json({ error: "Payment history contains an invalid or duplicated entry, or exceeds the recorded payment total." }, { status: 400 });
        }
      }
      await adminDb.collection("prospecEnquiries").doc(body.id).update({ ...safe, updatedAt: new Date().toISOString() });
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unsupported owner action." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "The owner update could not be saved." }, { status: 503 });
  }
}
