# Prospec Group — Project Operating Contract

## Identity and source lineage
- Product: Prospec Group, Botswana; 100% youth citizen-owned business group.
- Divisions: Prospec AG (marketing & advertising), Prospec Supplies (procurement and sourcing), Prospec NFC (NFC/QR digital business cards), Prospec AG Printing (printing, sublimation, heatpress, signage and branded products).
- Brand: teal/cyan, charcoal and white; flowing script Prospec wordmark with clean sans-serif UI; QWERTY voice; “We keep our noses in other people's business”; “Pitbulls of Branding”.
- Foundation: gatshaayanda/iteration13, source branch main, source commit d94dd55ad92de1ec2d0d98145c6f5e48a263b445.
- Target: gatshaayanda/prospec, branch main. Clean baseline pushed at d94dd55.
- Candidate review: John The Stylist Bw is an appointment/deposit-first salon PWA; The Plug is a sneaker/apparel sourcing-request PWA with guest/customer tracking and owner-scoped Firebase workflows. Both are narrower than Prospec's four-division business catalogue and operations needs. Iteration 13 was selected as the general Business OS foundation because its Store → Account → Briefcase, catalogue, quote/status, receipt and owner-workspace patterns fit the full product. No JTS/The Plug code, Firebase project, rules or credentials were transplanted. Their customer-first request patterns remain useful references for the later Prospec persistence pass.

## Design gate
Read DESIGN.md before visual work. Dominant genre Character; Loud public campaign moments; Data-led Account/Briefcase. Apply the direction across public Store, customer Account, receipts, owner Briefcase and important states.

## Architecture and current routes
- Next.js App Router, React storefront in src/app/page.tsx.
- Customer Account component: src/app/AccountWorkspace.tsx.
- Scripted guide: src/app/ServiceGuide.tsx — preserve behavior; adapt Prospec copy/actions only.
- Owner money insights: src/app/AdminMoneyInsights.tsx.
- UploadThing routes: src/app/api/uploadthing/.
- Firebase client scaffold: src/lib/firebase/client.ts.
- PWA registration: src/app/pwa-register.tsx; service worker: public/sw.js; offline route: src/app/offline/page.tsx; iOS guide: src/app/iphone-install/page.tsx.

## Customer workflow
Public visitor → browse compact expandable departments or search/filter the catalogue → select a priced or unpriced item → customer Account → submit enquiry → owner Briefcase review. Keep the public Store uncluttered, use clearly labelled illustrative imagery until approved media is uploaded, and make status/toast copy plain-language and action-oriented. All products are requestable, including unpriced items. Fixed catalogue prices are BWP and must be displayed as supplied. Items without a price are quote items and must display “Quote on request”, never P0.00 or unavailable. Every enquiry is written to `prospecEnquiries` with its authenticated customer UID and appears in the owner Briefcase through the server-side workspace API. Customer reads remain UID-scoped; supported customer writes queue through Firestore's persistent offline cache.

## Owner workflow
The sole public owner entry is the icon-only 💼 footer control. One access-word field, validated server-side against the exact environment key ADMIN_PASSWORD; no hard-coded fallback, no second credential and no Firebase staff account provisioning. Session cookie is HttpOnly, Secure in production, SameSite strict and expires after 12 hours. Owner UI inactivity lock remains 30 minutes.

## Data and security boundary
- Firebase project: `theworks-f4957` (explicitly supplied by the product owner for Prospec). Public web config is in `src/lib/firebase/client.ts` and `.env.example`; it is not a private credential.
- Customer sessions use persistent Firebase Anonymous Auth identities; each customer can read only their own `prospecEnquiries` documents. Firestore persistent local cache and multiple-tab manager queue writes while offline and sync on reconnect.
- Public storefront content is stored at `prospecPublic/storefront`. Customer profiles use `prospecCustomers/{uid}`. Enquiries use `prospecEnquiries/{id}` with owner-only status/quote/payment updates and customer-only message appends.
- Owner Briefcase reads/writes through `/api/admin/workspace`, protected by the HttpOnly owner session and Firebase Admin SDK. `FIREBASE_ADMIN_KEY` is required server-side and must match `theworks-f4957`; it is not the public web config.
- Owner catalogue/service CRUD, media references, availability, announcements, sprint rewards/special offerings and receipt profile are persisted together in `prospecPublic/storefront` by the protected owner API. The public client has read-only access to this document.
- UploadThing's customer/setup `fileUploader` remains available for enquiry attachments and pre-owner setup. Owner Briefcase media editors use the separate `adminMediaUploader` route, which verifies the HttpOnly owner session before issuing upload credentials. Keep UploadThing callbacks reachable; do not protect the whole callback route with page middleware.
- Firestore rules and the customer query index are maintained in `firestore.rules` and `firestore.indexes.json`. They must be published to the supplied Firebase project before production customer sync works.
- Anonymous Auth and Google provider sign-in must be enabled in Firebase Authentication, and the production domain must be listed as an authorised domain. Guest identity remains device-persistent until linked; verified Google sign-in provides cross-device recovery. Do not claim email/password account recovery.
- Do not add Firebase Storage rules. Keep UploadThing for approved uploads. The product owner has an existing database; connect to that project, not a newly invented one.
- No Firebase Storage rules. Keep UploadThing for approved uploads; do not copy credentials.
- Do not claim payment gateway, payment capture, email delivery or push notifications unless implemented and tested.
- Finance records: owner-entered payment updates are persisted to the matching prospecEnquiries record through the protected /api/admin/workspace endpoint when the owner workspace is connected. New paymentRecords entries retain amount, timestamp and receipt reference; paidAmount remains the cumulative compatibility field. Treat these as owner acknowledgements, never bank-verified settlement.
- Preserve requestedPrice as the immutable original request-value snapshot when a quote updates the current price. For legacy enquiries without requestedPrice, retain the existing stored amount and do not invent a historical value.
- Quote and payment history changes must remain on the same enquiry record so the owner workspace, customer Account and receipt continue to reference one enquiry. Validate payment history fields server-side; do not accept arbitrary client-supplied finance fields.
- Expense records and receipt attachments remain browser-local in AdminMoneyInsights. Do not describe them as shared, synced, consolidated or included in a profit calculation. A shared expense workflow requires a separate authenticated server-side design and migration plan.


## PWA / offline lock
- Preserve beforeinstallprompt early capture, retained native event, click-triggered browser prompt, dismissible bottom-fixed install-card placement (bottom edge; right-aligned on desktop), iOS Safari Share → Add to Home Screen guidance, embedded-browser handoff, service-worker registration/update lifecycle and offline shell. The customer may collapse the branded install card without dismissing it; explicit dismissal is in-memory for the current page only.
- The bottom-fixed placement is the approved Iteration 13/Africhiko pattern. Do not convert it to an inline/top-of-page element. Keep placement stable; change only branding/assets and isolated cache namespace. Do not fake a prompt, duplicate listeners or change native prompt lifecycle mechanics.
- Offline copy must explain that Firestore retains a persistent local cache and queues supported customer writes until connectivity returns. Uploads still require internet.

## Customer offline reliability — 30 November 2026
- Customer Account surfaces Firestore per-document pending-write acknowledgement. Failed customer enquiry writes remain visible locally and can be retried while connected using the original enquiry document ID; this is an idempotent retry, not a second request.
- Supported customer Firestore writes use the existing persistent local cache. Customer identity must already be initialized on the device before a fully offline submission can be attempted; first-time Google sign-in and UploadThing attachments require internet.
- Owner Briefcase CRUD remains online-only. Never imply that owner changes are queued offline or published from a disconnected device.
- Keep the service worker cache strategy, cache namespaces, update lifecycle and install prompt protected. The current network-first public navigation, cached shell and bounded approved-image strategy were reviewed and left unchanged in this release.
- Browser QA remains required for offline reload, queued enquiry/message, reconnect acknowledgement, duplicate prevention, failed-write retry and owner online-only messaging. Static verification does not prove runtime sync.

## Verification
- npm run lint
- npm run build (includes verify:identity, verify:offline and verify:typography)
- Review customer enquiry and owner status/quote flows; verify all unpriced catalogue items can be selected.
- Inspect mobile and desktop screenshots before claiming visual completion.
- Verify install, offline and update behavior on supported browsers/devices when available.
- Do not claim production database readiness until Firebase Authentication, Firestore rules/indexes, `FIREBASE_ADMIN_KEY`, customer ownership, owner authorization, shared persistence, upload policy and notification behavior are verified.

## Last verified checkpoint
- Baseline clone and push: d94dd55; source commit and target baseline match.
- Firebase integration: web client, persistent offline Firestore cache, anonymous customer identity, customer-owned enquiries/messages, public storefront listener, owner-session API and Firestore rules/index added. Firebase Console configuration and end-to-end QA remain acceptance gates.


## Owner Briefcase UX contract
- Main areas: Overview, Client work, Finance, Store & offers, Notes, Performance. These are clearer labels for existing sections, not feature removals.
- Keep the four Prospec divisions visible as business context; do not invent division-specific workflow automation or claim it exists.
- Preserve all existing owner controls and records: shift/session, availability, customers, enquiries, quotes, status, payment recording, expenses, receipts, Store identity/palette/catalogue/media/preview, announcements, sprint rewards, notes and insights.
- Use progressive disclosure for specialist forms while keeping primary work areas visible. Prefer recognition over recall and Prospec operational language.
- Owner text and form controls must be comfortably readable on desktop and mobile. Avoid micro-sized helper text and tiny navigation controls. Do not treat colour/contrast tweaks as a substitute for readable type, spacing and clear labels.

## Store media publishing and owner activity
- Owner media uploads use UploadThing's `adminMediaUploader`; do not route owner uploads through the public/customer uploader. The picker returns the confirmed UploadThing URL to the editor; the owner must save the product/service or announcement before it is published.
- Storefront writes are debounced and serialized to prevent older overlapping saves from overwriting newer catalogue/media edits. `/api/admin/workspace` reads the Firestore storefront document back after writing; the UI confirms a save only when the returned service/media payload matches.
- The public Store listens to `prospecPublic/storefront` with Firestore `onSnapshot`. This readback plus listener is the intended publish path; still perform browser QA for actual image delivery/rendering.
- Successful owner actions are recorded in the Briefcase Performance activity trail instead of producing a toast for every edit. Attribute image replacement/removal explicitly. Keep validation and genuine persistence failures visible.
- The owner Store/Account header is hidden while the owner Briefcase is open. The footer Briefcase is right-aligned on mobile, opposite the left-side guide launcher.
- The install card appears in Chrome only after `beforeinstallprompt` has been captured and retained; never render a dead Install action when Chromium has not supplied the event. iOS Safari may show its manual Share → Add to Home Screen guidance. Standalone and embedded browsers are excluded. Dismissal is in-memory for the current page only and must not use visit thresholds, cooldowns, localStorage or sessionStorage.
- Chrome install CTA must invoke the retained browser-owned `beforeinstallprompt` event directly from the explicit click whenever Chrome supplies it. The early `beforeInteractive` capture must remain active until React has adopted any early event and registered its own listener; register the React listener before setting `__iteration13PwaListenerReady` to avoid dropping an event in the handoff race.
- The Chrome Install CTA must call the retained event's `prompt()` method directly in the synchronous button-click call stack. Do not route through a timer, effect, synthetic event, or help modal. If Chrome has not supplied `beforeinstallprompt`, do not render the install invitation or a dead Install action. Do not substitute menu instructions or fabricate a native prompt. Chrome alone controls native install eligibility. iOS Safari retains its Share → Add to Home Screen guidance.
- Preserve the compact branded collapsible card, current responsive placement, embedded-browser handoff, service-worker lifecycle and offline shell.


## Current product-owner direction — Storefront & operations pass (30 November 2026)

This is the active next implementation scope. Read this section before continuing this work in a later chat. The product owner approved the following direction; do not reinterpret it as permission for a general redesign.

### Public divisions and catalogue language
- Keep the four existing divisions and their actual catalogue associations:
  - Prospec AG → **Branding & Marketing** (brand strategy, advertising, PR, social/content and creative identity).
  - Prospec Supplies → **Sourcing & Supplies** (local and international procurement/sourcing).
  - Prospec NFC → **NFC & Digital Business Cards** (NFC tap-to-share and QR digital cards/profiles).
  - Prospec AG Printing → **Printing & Branded Products** (banners, gazebos, apparel, signage, labels, vehicle branding and print production).
- Public department filters must use plain-English names. Use each division's real approved logo/mark beside its name only where the asset exists and remains legible at small sizes. Never invent or approximate a division logo. If no approved asset exists, use a restrained, consistent Lucide icon with a visible text label; emoji may be used only where it fits the brand and remains clear. Abbreviations may appear as secondary metadata, never as the only label.
- Keep Everything as the default filter. Show the selected state clearly and make it easy to return to Everything. Filters must operate on the actual offering division field, not decorative state.
- The catalogue should explain what a division does without forcing visitors to know internal names. Do not claim services or capabilities that are not supported by the current catalogue or owner-published records.

### Public customer journey
- The public Store should present a clear sequence: **Browse offerings → Select and enquire → My Account to track progress**.
- “A clear next step” is positioning copy, not a substitute for a working action. Every primary CTA must navigate to or invoke the relevant real customer journey.
- “Available offerings” must reflect the current published catalogue. Public cards should make it easy to understand the offering, its division, key details, price or “Quote on request”, availability and next action.
- Keep the mobile-first storefront compact and engaging. Use purposeful category imagery, approved Prospec media where available, and restrained iconography. Never invent client work, testimonials, product photos, availability, stock, urgency or performance claims.
- Use short microcopy, visible status feedback, and progressive disclosure for secondary detail. Shimmer/skeleton states are permitted only while real content is loading; provide accessible labels and a reduced-motion alternative. No fake loading, decorative shimmer on static content, or motion that obscures controls.
- Do not add a long onboarding form or extra steps to the customer request flow. Preserve the existing Google-link/customer identity decisions and guest-to-account continuity already implemented.

### Offerings: owner publishing and public availability
- Offerings are distinct from announcements. Each offering is a catalogue record with stable identity, division, title, description, media, price mode/value, publication state, availability state, ordering and optional publication window where supported.
- Build on the existing `prospecPublic/storefront` document and owner-only `/api/admin/workspace` persistence unless code evidence proves a safe reason to extend the model. Preserve existing service IDs, fields and historical customer request snapshots. Existing records must remain visible/editable; do not wipe or reseed the catalogue.
- Owner controls should support create, edit, save, publish/unpublish or pause, archive/delete only with a clear confirmation, per-offering availability (available / limited / unavailable), and sensible ordering. Keep existing hide/show and CRUD semantics working.
- Price must support a fixed amount or quotation-based offering. A quote-based item must show “Quote on request”, never P0.00. Do not silently convert currency or change existing stored prices.
- Public Store shows only offerings eligible for public display. Paused, draft, archived or out-of-window items must not be presented as currently available. Availability is not the same as publication: an unavailable offering may remain visible with an honest unavailable state if that is the chosen owner setting.
- Existing global storefront availability remains a group-level emergency/operating switch. Add per-offering availability without changing or removing the group-level control.

### Announcements: separate editorial publishing workflow
- Replace the single-message-only limitation with a collection of announcement records, while retaining a compatibility path for the existing legacy announcement fields until migration/readback is verified.
- Each announcement should support headline, short body, optional image, status (draft / scheduled / published / paused / archived), start time, expiry time, audience (whole group or one division), ordering and timestamps.
- Validate date ranges, content length, URLs/media and allowed audience values server-side as well as in the UI. Only published, in-window records for the selected audience may appear publicly.
- Owner media uploads must continue through the authenticated `adminMediaUploader` UploadThing route. Never use the public uploader for owner content or Firebase Storage.
- Do not silently discard the existing announcement. Preserve it as a legacy published item or migrate it safely and idempotently; prove readback before retiring compatibility fields.

### Customer request → division → Briefcase lifecycle
- Keep one shared Prospec customer account and one shared `prospecEnquiries` collection. Each new enquiry must retain a stable customer UID and immutable item snapshots, and include a validated division association for every selected catalogue item.
- Derive division association from the server's trusted published catalogue record, not a client-supplied division string. For mixed-division enquiries, preserve all division associations and expose the request to each relevant operational context without duplicating the customer enquiry or losing the shared conversation/history.
- Existing enquiries without a reliable division association must remain accessible in the group-wide owner view. Do not guess their division or silently hide them. Provide an explicit “Unassigned / legacy” context until safely classified.
- The owner Briefcase must show real records read from the same source as the customer account. Customer status, quote, messages and permitted updates must reflect the same enquiry. Keep customer reads UID-scoped and owner mutations behind the HttpOnly owner session/server API.
- Verify customer create → server validation → Firestore persistence → owner queue visibility → owner response/status/quote → customer account readback. Do not claim end-to-end completion based only on the existence of API routes or listeners.
- Division selection in the Briefcase must not imply that separate division-specific queues, staff accounts, finance ledgers or authorization roles exist unless those are actually implemented and tested. Keep owner-wide oversight and make division filters transparent.

### Implementation sequence and protection boundary
1. Inspect current code and current data shapes before each schema change. Confirm latest main and avoid overwriting concurrent work.
2. Update this AGENTS.md and the project work log/checklist as implementation progresses.
3. Implement plain-language division filters and public next-step/catalogue presentation.
4. Implement backwards-compatible offering publication/per-item availability.
5. Implement backwards-compatible multi-announcement publishing.
6. Verify and complete the shared enquiry lifecycle and division attribution, including legacy records.
7. Run lint and the production build/identity/offline/typography checks. Review the actual CI result.
8. Perform end-to-end browser QA at mobile and desktop sizes, including owner auth, customer account, publishing/readback, media, offline and PWA smoke checks. Do not change protected PWA or chatbot mechanics.
9. Push the reviewed result to main only after the checks are green or after explicitly documenting a proven external blocker. A push is not a deployment.

### Research-informed interaction rules
- Prefer recognition over recall: plain-language labels, text alongside icons, visible selected states and clear next actions.
- Use visual marks for genuinely distinct divisions, but never rely on an icon/emoji alone to explain a service category.
- Use progressive disclosure: keep the common action visible; put specialist scheduling/audience/advanced settings behind a clearly labelled “More options” disclosure.
- Keep public filters and results count/context visible. Do not hide selected filters or make the visitor infer why the catalogue changed.
- Use concise, human language and compact layouts. Avoid long forms, excess cards, ornamental UI, false urgency, misleading stock states and decorative motion.
- Use skeleton/shimmer only for real asynchronous loading. Honour `prefers-reduced-motion`, retain focus visibility, provide accessible names and keep touch targets usable.
- Relevant reference principles: Nielsen Norman Group recognition rather than recall and progressive disclosure; Baymard product-list/filtering usability and visual filters. Apply principles, not copied layouts.

### Acceptance checkpoint — do not mark complete without evidence
- [ ] Division names are plain-English, correct and visibly paired with approved logos or appropriate labelled icons.
- [ ] Everything/default and all four filters return the correct real catalogue records.
- [ ] Public next-step CTA reaches the actual request/account flow.
- [ ] Owner creates/edits/publishes/pauses an offering; public listener reflects saved data after server readback.
- [ ] Per-offering availability is visible and independent of group-wide availability.
- [ ] Quote-based offerings never display a zero price.
- [ ] Owner creates/schedules/pauses/archives announcements; public visibility respects status, time window and audience.
- [ ] Existing legacy offerings, announcement and customer enquiries survive migration/compatibility.
- [ ] Customer enquiry is visible to owner in the correct division context and customer sees owner updates.
- [ ] Customer ownership, owner session, UploadThing authorization, offline behaviour, PWA installation and chatbot protections remain intact.
- [ ] Lint/build/verification and real mobile/desktop functional/visual QA are recorded separately.


## Pricing specials and promotional discounts — approved implementation brief

This is the next planned Store & offers capability. It is a public catalogue promotion workflow inspired by the proven Storefront Studio in `gatshaayanda/the-plug`, adapted to Prospec's four divisions and enquiry-based customer journey. It is not permission to copy The Plug's sneaker-specific presentation or to turn Prospec into an ecommerce checkout.

### Keep the three discount concepts separate
- **Pricing specials** are owner-published, time-bounded promotions attached to individual catalogue offerings. They change the displayed promotional price while active.
- **Customer discount claims / reward codes** are the existing claim-and-redemption mechanism represented by the current reward/discount fields and `discountClaims`. Preserve its current behaviour; do not repurpose it as the specials engine.
- **Enquiry quotes and payment history** are the negotiated/recorded values on an enquiry or receipt. Preserve historical quote, discount, payment and receipt snapshots; a later catalogue promotion must never rewrite them.

### Existing foundation to extend
- The current catalogue `Service` record has a stable `id`, division/industry association and ordinary `price`; it does not yet have a dedicated promotional-price publishing lifecycle.
- Owner Store & offers state is persisted to `prospecPublic/storefront` through the authenticated `/api/admin/workspace` route. Public Store reads the shared document. Extend this existing persistence path and readback verification; do not introduce another database or public write path.
- Owner media uploads must use the existing authenticated UploadThing `adminMediaUploader`. Never use the public/customer uploader for owner promotions and do not add Firebase Storage.
- The public journey remains browse → select → enquire → track in the shared customer Account. Prospec is enquiry-led: a displayed special is not a payment gateway, guaranteed stock reservation, checkout, or proof that payment has been captured.

### Promotion record and price rules
- Introduce a backwards-compatible promotion record with a stable promotion ID and a stable link to the existing offering/service ID. Do not replace service IDs, rewrite the existing catalogue, or use array positions as identities.
- A promotion should carry: offering ID, optional short promotional title/label, regular/list price snapshot, special price, calculated amount saved, calculated percentage saved, optional image/media reference, status, start timestamp, end/expiry timestamp, audience, display order, created/updated timestamps and owner attribution where the existing activity model supports it.
- Use the offering's existing BWP catalogue price as the regular/list price source when creating a new promotion; retain a snapshot on the promotion so the displayed comparison and historical promotion record remain understandable if the catalogue price later changes. Do not silently convert currency or alter stored catalogue prices.
- Special price must be a finite, non-negative BWP amount and strictly lower than the regular price. Reject invalid values and zero/negative regular prices where a percentage/discount cannot be meaningfully calculated. Calculate savings and percentage from validated numeric values; do not trust client-supplied calculated fields.
- Quote-on-request offerings do not have a numeric base price and must not be given a fabricated numeric discount. Keep them quote-based unless a separately approved quote-special model is specified.
- Permit multiple promotion records over time, including future scheduled promotions, but prevent overlapping eligible promotions for the same offering unless a later product-owner decision explicitly defines stacking. Never stack discounts implicitly.
- Define rounding consistently for BWP display and calculations; retain precise validated numeric values in storage and format only at presentation boundaries.

### Owner Briefcase — Store & offers
- Add a clearly labelled Specials / Pricing promotions area within the existing Store & offers workspace. Do not bury it in announcements or the reward-code editor.
- Owner can create, edit, preview, publish, schedule, pause, resume, archive and delete a promotion. Deletion requires clear confirmation; archive is preferred for preserving history.
- Creation/editing includes offering selection, current regular price context, special price, optional label/image, start and expiry, audience and ordering. Keep common fields visible and put scheduling/audience/advanced controls behind progressive disclosure.
- Show a live calculation preview for amount and percentage saved. Recalculate when either price changes and show validation immediately without allowing an invalid save.
- Use the existing owner session and protected workspace API for every mutation. Validate ownership, offering existence, division association, status, dates, audience, media URL and all price arithmetic server-side. Do not rely on hidden UI controls or client validation for authorization.
- Preserve the existing Store autosave serialization/readback guarantees. Confirm a promotion is saved only after server readback matches the persisted record. Surface genuine save failures; do not show success optimistically.
- Record meaningful promotion actions in the existing owner activity trail if supported, without creating noisy activity entries for every keystroke.

### Promotion lifecycle and public eligibility
- Support statuses: draft, scheduled, published, paused and archived. Only a published promotion whose start/end window includes the current time is eligible for public display.
- A promotion with a future start is scheduled/not yet active; an expired promotion is no longer live; paused, draft and archived promotions are never presented as current specials.
- Validate start before end. Define timezone handling explicitly and store timestamps in a consistent machine-readable form; render in the intended Botswana/local business context without ambiguous date strings.
- Audience must support the whole Prospec Group and, where required, a specific one of the four divisions. Public filtering must use the actual offering division and validated audience values.
- Public Store should show a clear special label, the crossed-out regular price, the special price, amount/percentage saved and relevant end date only when useful. Keep the offering name, division, description, availability and enquiry action clear. Do not rely on colour alone to communicate a discount.
- Keep specials visually distinct from editorial announcements and reward-code campaigns. Do not duplicate the same promotion in several sections or imply urgency unless a real expiry exists.
- A promotion does not override offering publication or availability. A hidden/unpublished offering cannot be promoted publicly; an unavailable offering must remain honestly marked unavailable even if a promotion record is live.

### Customer selection, enquiry snapshots and expiry races
- When a customer selects an offering with an eligible special, capture an immutable selection snapshot containing offering ID/name/division, regular price, special price, promotion ID, promotion label, calculated savings, currency and the exact displayed/selected price.
- Preserve the existing customer identity, same-device continuity, Google linking, offline Firestore cache, pending-write acknowledgement, retry and duplicate-prevention behaviour. Do not remove offline enquiry submission to force a network-only checkout.
- A promotion expiring or changing between selection and enquiry submission must never silently rewrite the customer's captured price. On an online submission, re-check current promotion eligibility where the existing server validation boundary permits it and return a clear refresh/confirm outcome if the offer changed. For an offline queued submission, retain the original local snapshot; reconcile after sync and flag a changed/expired offer for owner review or customer confirmation. Never silently charge, quote or substitute a different amount.
- The enquiry remains a request for Prospec to review. The promotion snapshot is the price the customer saw/requested, not an automatic promise of stock, acceptance or payment. Owner may respond with a quote under the existing enquiry lifecycle, with the difference made explicit to the customer.
- Existing enquiries and receipts must continue to render exactly from their historical snapshots when no promotion ID exists. Do not backfill invented promotion references into legacy records.

### Validation and QA acceptance
- [ ] Owner can create/edit/save a promotion against a real existing priced offering; invalid or quote-only price cases are rejected correctly.
- [ ] Savings amount and percentage are calculated from trusted values and formatted consistently in BWP.
- [ ] Draft, scheduled, published, paused, archived, future and expired states produce the correct owner and public visibility.
- [ ] Start/end boundaries, timezone, invalid ranges and overlapping promotions are tested.
- [ ] Division audience and whole-group audience filter against the real offering division.
- [ ] Unpublished/hidden offerings cannot leak through a live promotion; availability remains independent and honest.
- [ ] Owner media uses authenticated UploadThing and survives save/readback and public rendering.
- [ ] Customer selection captures the correct promotion and immutable price snapshot.
- [ ] Expiry/change between selection and submission is handled without silent price mutation, including offline queue/reconnect.
- [ ] Existing discount claims/reward codes, enquiry quotes, payment records, receipts, announcements, service CRUD and catalogue prices remain unchanged.
- [ ] Owner authorization, customer UID-scoped reads, Firestore offline behaviour, PWA install/update lifecycle and chatbot behaviour remain intact.
- [ ] Lint, production build and existing identity/offline/typography/availability verification pass; browser functional and visual QA is separately recorded at mobile and desktop sizes.

### Reference workflow inspected
The Plug's Storefront Studio provides the useful workflow reference: featured content/live offers, regular and special prices, calculated savings, image upload, draft/scheduled/published/paused/archived lifecycle, start/expiry, audience, ordering and owner CRUD. Its public feed renders live offers with a promotional label, regular/special prices and savings, and carries the selected item/price into its customer request flow. Reuse these proven workflow ideas, not its business-specific labels, sneaker catalogue assumptions or visual identity.

## Prospec master logo — asset usage and icon requirements

- The product owner explicitly confirmed that `public/ProspecLogo.png` is the master logo for the entire Prospec Group system, despite the artwork containing the words “AG Printing”. Treat it as the source-of-truth group logo; do not reinterpret it as division-only, redraw, recolour, crop destructively, trace or replace it with an invented mark.
- Use the full logo where its proportions and available space support it: public Store brand/header, appropriate owner/customer brand moments, social/share preview and other branded surfaces. Keep it crisp, correctly proportioned and legible; use `object-fit: contain` for the full logo. Do not force the full wordmark into tiny controls or repeat it decoratively throughout the interface.
- The logo may be used as the source for app icons, browser favicon and Apple touch icon, but first inspect its actual dimensions, aspect ratio, transparent padding and legibility at small sizes. Create dedicated square 192×192 and 512×512 PNG derivatives with suitable background/clear safe area; create a maskable variant only when the mark remains safely inside the maskable zone. Do not simply rename the master file or declare incorrect dimensions in the manifest.
- Once verified derivatives are created, update all active icon declarations consistently: Next metadata icons in `src/app/layout.tsx`, generated manifest in `src/app/manifest.ts`, static `public/manifest.webmanifest` if it remains part of the served/offline contract, and any favicon/apple-touch references. Ensure shortcut icons use the same approved app icon. Remove stale icon references only after confirming no route/build/browser relies on them.
- Preserve the current PWA manifest identity, display settings, launch behaviour, theme colours, service-worker lifecycle, cache namespace and install prompt mechanics. This is a brand-asset replacement, not permission to alter installation behaviour.
- Update social preview metadata to use the approved full logo only after confirming a suitable share-image composition and dimensions. Do not assume a favicon-sized asset is a good Open Graph image.
- Keep division-specific marks separate from the group master logo. The group logo is not a substitute for a division mark; use an approved division-specific asset beside a plain-English division name only when it exists, otherwise retain the approved labelled Lucide icon.
- Verify the full logo and each generated icon at actual header, browser-tab, installed-app, iOS home-screen and social-preview sizes. Check contrast against light/dark surfaces and ensure transparent edges do not disappear.
- The master image was added to `public/ProspecLogo.png` in commit `b96aecc`. Its binary appearance and dimensions must be checked in the working repository before producing derivatives or claiming icon integration complete. Until that inspection is done, keep existing verified icon assets and references unchanged.

## Offering Specials — shared promotion workflow
- Specials are separate from Customer Rewards / sprint discount claims and announcements. Do not reuse `discountAmount`, `discountClaims`, reward codes or announcement fields for catalogue promotions.
- Shared records live in `prospecPublic/storefront.specials`, written only through the owner-authenticated `/api/admin/workspace` endpoint. The owner Briefcase manages them; Growth Desk receives no Specials data in its workspace response and cannot mutate the field.
- Each Special references an existing offering ID and its current division, and stores regular price, special price, optional ISO start/expiry timestamps, lifecycle status, and created/updated timestamps. The server validates the offering/division, positive prices (special below regular), status, date range, scheduled start date and overlapping published/scheduled windows.
- Public Store cards display only `Published` or `Scheduled` records inside their date window, and only while the offering itself is visible. Date eligibility is evaluated client-side on a short clock refresh; no scheduled promotion appears early and expiry/pause immediately removes the special price without a catalogue edit.
- Enquiry submission snapshots each selected item's division, regular price, effective special price, Special ID and savings into `serviceItems`. Customer Account and owner Briefcase display that snapshot. Later promotion edits or deletion must not rewrite historical enquiries.
- Do not introduce payment capture, discount claims, redemption, reward codes or changes to the existing Customer Rewards flow as part of Specials.
- Growth Desk cannot delete an offering that still has an owner-managed Special; the owner must remove/archive the Special first. Preserve existing enquiry records and their snapshots.

## Performance reporting and finance ledger — 1 December 2026
- The root layout already mounts Vercel Web Analytics and Speed Insights. Keep one provider instance; do not add duplicate scripts or confuse local journey events with provider traffic.
- The owner-only /api/admin/analytics endpoint reads Vercel Web Analytics aggregate visits using server-only VERCEL_API_TOKEN, VERCEL_PROJECT_ID and optional VERCEL_TEAM_ID. Never expose the token in a public environment variable or client response. If configuration is absent or rejected, show an explicit unavailable/configuration state; never fabricate traffic.
- Vercel Speed Insights collection is mounted separately. Its Core Web Vitals are inspected in the Vercel project dashboard and must not be presented as Web Analytics visitor/pageview counts.
- The top “Offline access ready” indicator means the Store shell is cached for this device. Its disclosure separately states whether the browser is currently online or offline. Do not change the PWA lifecycle, install prompt, cache strategy or sync semantics to clarify this copy.
- Finance's request ledger is a read-only view of the selected division's existing enquiry records. It must not introduce duplicate write paths or imply bank verification. Expenses remain browser-local until an explicit, loss-safe migration and authenticated cloud persistence workflow is approved and tested.