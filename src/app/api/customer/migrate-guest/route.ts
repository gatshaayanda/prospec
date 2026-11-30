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
    // A Google-linked anonymous account can retain "anonymous" as the
    // token's original sign-in provider. Verify the linked provider against
    // the authoritative Firebase Auth user record instead.
    const googleUser = await adminAuth.getUser(google.uid);
    const hasGoogleProvider = googleUser.providerData.some(provider => provider.providerId === "google.com");
    if (!hasGoogleProvider || !googleUser.emailVerified || !googleUser.email) {
      return NextResponse.json({ error: "Use a verified Google account to recover your Prospec customer records." }, { status: 403 });
    }

    // The saved guest token may be stale after an account-collision sign-in.
    // Its failure must not prevent the verified-email recovery path below.
    let guestUid: string | null = null;
    if (typeof body.guestIdToken === "string" && body.guestIdToken) {
      try {
        const guest = await adminAuth.verifyIdToken(body.guestIdToken, true);
        if (guest.firebase?.sign_in_provider === "anonymous") guestUid = guest.uid;
      } catch {
        guestUid = null;
      }
    }

    const db = getProspecAdminDb();
    const googleEmail = googleUser.email.trim().toLowerCase();
    const candidates = new Map<string, QueryDocumentSnapshot>();
    if (guestUid && guestUid !== google.uid) {
      const byGuest = await db.collection("prospecEnquiries").where("customerId", "==", guestUid).get();
      for (const enquiry of byGuest.docs) candidates.set(enquiry.id, enquiry);
    }

    // Also recover when the browser lost its guest handoff token. Only records
    // whose saved email matches the verified Google email can be reassigned.
    const byEmail = await db.collection("prospecEnquiries").where("email", "==", googleEmail).get();
    for (const enquiry of byEmail.docs) candidates.set(enquiry.id, enquiry);

    let migrated = 0;
    const batches: QueryDocumentSnapshot[][] = [];
    let batch: QueryDocumentSnapshot[] = [];
    for (const enquiry of candidates.values()) {
      const data = enquiry.data();
      const ownerUid = typeof data.customerId === "string" ? data.customerId : "";
      const recordEmail = typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
      if (!ownerUid || ownerUid === google.uid || recordEmail !== googleEmail) continue;

      if (guestUid && ownerUid === guestUid) {
        batch.push(enquiry);
      } else {
        let owner;
        try { owner = await adminAuth.getUser(ownerUid); }
        catch { continue; }
        // Never transfer a request from another provider-linked Firebase user.
        if (owner.providerData.length === 0) batch.push(enquiry);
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
