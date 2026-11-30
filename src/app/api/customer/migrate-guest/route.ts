import { NextRequest, NextResponse } from "next/server";
import { getProspecAdminAuth, getProspecAdminDb } from "@/lib/firebase/admin";
import type { QueryDocumentSnapshot } from "firebase-admin/firestore";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json() as { guestIdToken?: unknown; googleIdToken?: unknown };
    if (
      typeof body.googleIdToken !== "string" ||
      body.googleIdToken.length > 10000 ||
      (body.guestIdToken !== undefined && (typeof body.guestIdToken !== "string" || body.guestIdToken.length > 10000))
    ) {
      return NextResponse.json({ error: "A verified Google sign-in is required to recover customer requests." }, { status: 400 });
    }

    const adminAuth = getProspecAdminAuth();
    const google = await adminAuth.verifyIdToken(body.googleIdToken, true);
    if (google.firebase?.sign_in_provider !== "google.com" || google.email_verified !== true || !google.email) {
      return NextResponse.json({ error: "Use a verified Google account to recover your Prospec customer records." }, { status: 403 });
    }

    let guestUid: string | null = null;
    if (typeof body.guestIdToken === "string" && body.guestIdToken) {
      const guest = await adminAuth.verifyIdToken(body.guestIdToken, true);
      if (guest.firebase?.sign_in_provider !== "anonymous") {
        return NextResponse.json({ error: "The previous session is not an anonymous Prospec guest account." }, { status: 403 });
      }
      guestUid = guest.uid;
    }

    const db = getProspecAdminDb();
    const googleEmail = google.email.trim().toLowerCase();
    const candidates = new Map<string, QueryDocumentSnapshot>();
    if (guestUid && guestUid !== google.uid) {
      const byGuest = await db.collection("prospecEnquiries").where("customerId", "==", guestUid).get();
      for (const enquiry of byGuest.docs) candidates.set(enquiry.id, enquiry);
    }

    // Recovery must still work when the browser lost the guest handoff token.
    // A verified Google email is matched only to enquiries owned by an anonymous
    // Firebase identity; records belonging to another signed-in account are never reassigned.
    const byEmail = await db.collection("prospecEnquiries").where("email", "==", googleEmail).get();
    for (const enquiry of byEmail.docs) candidates.set(enquiry.id, enquiry);

    let migrated = 0;
    const batches: QueryDocumentSnapshot[][] = [];
    let batch: QueryDocumentSnapshot[] = [];
    for (const enquiry of candidates.values()) {
      const data = enquiry.data();
      const ownerUid = typeof data.customerId === "string" ? data.customerId : "";
      if (!ownerUid || ownerUid === google.uid) continue;
      if (guestUid && ownerUid === guestUid) {
        batch.push(enquiry);
      } else {
        let owner;
        try { owner = await adminAuth.getUser(ownerUid); }
        catch { continue; }
        if (owner.providerData.length === 0 && typeof data.email === "string" && data.email.trim().toLowerCase() === googleEmail) {
          batch.push(enquiry);
        }
      }
      if (batch.length === 400) { batches.push(batch); batch = []; }
    }
    if (batch.length) batches.push(batch);

    for (const group of batches) {
      const writeBatch = db.batch();
      for (const enquiry of group) writeBatch.update(enquiry.ref, { customerId: google.uid });
      await writeBatch.commit();
      migrated += group.length;
    }

    const guestProfileRef = guestUid ? db.collection("prospecCustomers").doc(guestUid) : null;
    const googleProfileRef = db.collection("prospecCustomers").doc(google.uid);
    const [guestProfileSnapshot, googleProfileSnapshot] = await Promise.all([
      guestProfileRef ? guestProfileRef.get() : Promise.resolve(null),
      googleProfileRef.get(),
    ]);
    const guestProfile = guestProfileSnapshot?.exists ? guestProfileSnapshot.data() || {} : {};
    const googleProfile = googleProfileSnapshot.exists ? googleProfileSnapshot.data() || {} : {};
    await googleProfileRef.set({
      uid: google.uid,
      name: typeof googleProfile.name === "string" && googleProfile.name ? googleProfile.name : (typeof guestProfile.name === "string" ? guestProfile.name : (google.name || "")),
      email: typeof googleProfile.email === "string" && googleProfile.email ? googleProfile.email : googleEmail,
      phone: typeof googleProfile.phone === "string" && googleProfile.phone ? googleProfile.phone : (typeof guestProfile.phone === "string" ? guestProfile.phone : ""),
      createdAt: typeof googleProfile.createdAt === "string" ? googleProfile.createdAt : (typeof guestProfile.createdAt === "string" ? guestProfile.createdAt : new Date().toISOString()),
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    if (guestProfileSnapshot?.exists && guestUid !== google.uid) await guestProfileRef?.delete();

    return NextResponse.json({ ok: true, migrated });
  } catch {
    return NextResponse.json({ error: "Prospec could not securely recover the previous customer records. Keep this signed-in session and try again shortly." }, { status: 503 });
  }
}
