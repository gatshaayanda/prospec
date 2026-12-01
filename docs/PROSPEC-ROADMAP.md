# Prospec operating roadmap and QA checkpoint

Last updated: 1 December 2026  
Repository: `gatshaayanda/prospec`  
Branch: `main`

This is the working delivery and acceptance record for the Store, Customer Account, Performance and Finance follow-through. It supplements the project operating contract in `AGENTS.md`; it does not replace the protected-flow rules or authorize unrelated redesign.

## Current checkpoint

Latest implementation commit: `1f8c96302793f4dee47c8c1e295515192b0166f9`

Changes in this checkpoint:
- Customer Account now renders a live, one-second promotion countdown beside the Botswana-local expiry date.
- Public Store promotion badges show the same countdown and an unambiguous Botswana-local date.
- Promotion eligibility refresh is scheduled at the next actual start/expiry boundary (with a 30-second maximum refresh interval as a fallback), so an expired special stops controlling the displayed/selected price at the boundary rather than waiting for the next fixed polling tick.
- Finance labels distinguish accepted/in-progress work from all non-declined requested value.
- New enquiries capture an original requested-price snapshot. Sending a custom quote preserves that original request value instead of overwriting it.
- Finance now separates quoted value and quoted balance due from requested value, accepted pipeline and payments received.
- Owner-recorded payment entries retain amount, timestamp and receipt reference on the enquiry record; the cumulative paid amount remains backward-compatible. The protected workspace API validates the new payment history fields.
- The owner request view displays individual payment history and distinguishes shared owner-recorded payment status from local preview status. This is still manual acknowledgement, not bank verification.

Previous customer Account disclosure work: `b50bbcdb22780e92df28328415b3a9c5a0fcfa10`.

### Deployment status

- GitHub `main` has received the implementation commits.
- The connected Vercel account currently returns no Vercel project linked to `gatshaayanda/prospec`; the team project listing also returned no matching Prospec project.
- GitHub reports a Vercel status check as pending for the current `main` head. The Vercel deployment lookup still cannot resolve a project/deployment for this repository, so no successful build or production deployment is claimed.
- Therefore no production deployment or deployed-screen verification is claimed from this checkpoint. Reconnect/link the intended existing Vercel project before using the live site as the acceptance surface. Do not create a replacement project or alter deployment settings as part of this code change.

### Verification status

- Source inspection: completed for `AGENTS.md`, `DESIGN.md`, Customer Account, storefront page, workspace API and Finance/Performance calculations.
- Lint: not run.
- Production build and `verify:identity`, `verify:offline`, `verify:typography`: not run.
- Browser functional QA: not run.
- Mobile/desktop visual QA: not run.
- Firebase live-data and offline/reconnect QA: not run.

A GitHub push is not a deployment. A source change is not proof of runtime behaviour.

## Workstream 1 — Customer Account and current specials

**Status: implementation updated; deployment and browser acceptance pending.**

Expected behaviour:
- Business updates and Current specials remain separate, compact, collapsed-by-default disclosures in the Customer Account.
- Only published, currently eligible specials attached to visible offerings appear as current offers.
- The offer shows the offering name, division, regular price, special price, savings and expiry.
- Countdown is calculated from the stored expiry instant and updates every second. It changes to “Offer ended” at expiry.
- The public Store and Account use the same promotion eligibility rules. A promotion must stop applying to new selections at its expiry boundary.
- Existing enquiry item snapshots remain immutable. A request submitted before a promotion began keeps its recorded regular price; a request selected during an eligible promotion keeps the captured promotional price and Special ID.
- Offline queued submissions retain their original selection snapshot; do not silently replace a captured price after reconnect.

Acceptance checks:
- Confirm the latest `main` commit is the source of the intended production deployment.
- Confirm Account shows the two disclosure rows in the intended position and the previous legacy announcement is not duplicated elsewhere.
- Test a live offer with a known expiry, including a short countdown, the exact expiry boundary, and the post-expiry regular price.
- Test a future scheduled offer before and after its start.
- Test Store selection and Account request snapshots before/after expiry.
- Verify historical request and receipt values do not change.

## Workstream 2 — Promotion lifecycle and date/time consistency

**Status: source-level lifecycle review started; full boundary QA pending.**

Rules:
- Store specials are distinct from announcements and reward/discount claims.
- Only eligible published/scheduled records inside their date window affect public prices.
- Paused, draft and archived promotions never affect public prices.
- Promotion start/end timestamps are machine-readable instants. Customer-facing dates are rendered in the `Africa/Gaborone` timezone.
- An expired promotion must not remain applied to a new selection, even if the customer page has been open for a long time.
- Existing historical snapshots must never be rewritten by later promotion edits, pause, expiry or deletion.

Acceptance checks:
- Exercise start and expiry at the exact saved instant, including a page left open across the boundary.
- Check a customer account left open across expiry.
- Check the owner lifecycle label after start/expiry.
- Confirm no overlapping or stacked special is applied unless a separately approved rule exists.
- Confirm quote-on-request offerings cannot receive fabricated numeric special prices.
- Verify the same promotion state across Store, Account and owner Briefcase.

## Workstream 3 — Performance and analytics definitions

**Status: source reviewed; data reconciliation and UX acceptance pending.**

Current source definitions:
- Customer enquiries = request/job records in the selected workspace/division.
- Open work = requests not Completed or Declined; this includes new enquiries awaiting review.
- Completed work = requests with Completed status.
- New enquiries = the New request subset of total enquiries. It is expected to overlap with Open work.
- Store visits, selections, account opens and journey events are local to the current browser/device. They are not shared visitor analytics and do not represent unique people across devices.
- Shared enquiry totals come from the owner workspace when its connection is confirmed.
- Local journey events are activity signals, not proof of submitted requests, accepted work, revenue or sales.

Interpretation guardrails:
- “2 enquiries / 2 open / 2 new / 0 completed” can be internally consistent: both requests may be new and awaiting review.
- “Requests started” and “requests submitted” are different funnel events. Started minus submitted can indicate unfinished starts, but does not prove two separate customers or lost sales.
- A small Store visit count and a much larger journey-event count are not directly comparable: one is a visit counter, the other is event volume.
- Do not label local device activity as site-wide analytics, unique customers, conversion rate or live telemetry.

Next improvement after deployed QA:
- Present the metric scope and time/source boundary beside the figures, with a clear distinction between shared operational records and this-device activity.
- Reconcile the funnel counts against actual recorded event definitions before adding conversion percentages or trends.
- Do not invent traffic, capacity, sales or infrastructure telemetry.

## Workstream 4 — Finance and business records

**Status: source-level finance improvements pushed; deployed and record-level acceptance pending.**

Current source definitions and implementation:
- Payments received = owner-entered amounts on enquiry records. When the owner workspace is connected, payment updates are written through the protected /api/admin/workspace endpoint to Firestore. They are acknowledgements entered by the owner, not bank-feed verification or proof of settlement.
- New payment entries now retain an individual amount, timestamp and receipt reference in paymentRecords; the cumulative paidAmount remains for backward compatibility with existing receipts and calculations. Earlier records with only a cumulative total are explicitly identified as legacy history without individual entries.
- Completed work value = total current request/quote value for Completed requests.
- Accepted work pipeline = total current request value for Accepted and In progress requests only.
- Requested value = original request amount for every request except Declined, using the new requestedPrice snapshot when present. Newly submitted requests capture this amount; when an owner sends a quote, the original requested amount is preserved rather than overwritten. Older records without this snapshot fall back to their current stored price and cannot be historically reconstructed from this change.
- Quoted value = owner-issued quotedPrice totals for non-declined requests.
- Quoted balance due = quoted value less owner-recorded payments, floored at zero for each request.
- Completed · unpaid = remaining current request value on Completed requests after recorded payments.
- Expenses and receipt attachments remain browser-local. They are not shared owner records and are not included in shared financial totals. No OCR or cloud sync is performed.

Interpretation guardrails:
- Requested value may be non-zero while Accepted work pipeline is zero if all requests are New/Reviewing or already Completed.
- Requested value is not cash received, booked revenue, accepted work or profit.
- Quote value and quote balance are separate workflow measures; do not add them to requested value or payments received.
- Completed work value is not the same as payments received.
- Local expenses must not be subtracted from shared request values or described as consolidated profit/loss.
- Do not claim payment gateway integration, automated bank reconciliation, bank balances, tax statements or cloud-synced expenses.

Remaining work:
- Reconcile displayed totals against real Firestore records on the deployed app, including legacy requests, partial payments, full payments, quotes, completed and declined work.
- Verify that owner payment updates survive reload and appear on the same customer enquiry/receipt without duplicate entries.
- Make selected division / all-divisions scope consistent across every total.
- A shared expense register remains a separate, approved authenticated workflow with server-side persistence, receipt-upload design and a migration plan. Do not silently move or discard existing local expense records.
- Consider a dedicated payment ledger collection / transaction-based idempotency if multiple concurrent owner devices need to record payments safely; the current payment history is stored on the enquiry record and relies on the existing owner update flow.

## Delivery order

1. **Restore deployment visibility** — product owner reconnects the intended existing Vercel project to this repository; verify the deployed commit.
2. **Customer Account acceptance** — verify disclosures, placement, active specials and historical price snapshots on the deployed app.
3. **Promotion boundary QA** — test countdown, scheduled start, exact expiry, regular-price fallback and offline queued requests.
4. **Performance reconciliation** — compare each displayed count with its source records and document the device/shared boundary.
5. **Finance reconciliation** — compare every displayed amount with request status/payment records and confirm local expense isolation.
6. **Regression acceptance** — customer Google linking, guest continuity, request submission/retry, owner Briefcase, Store CRUD, UploadThing, offline cache, install prompt and chatbot protections.
7. **Checkpoint** — record exact commit, CI checks, browser/device QA evidence and deployment separately.

## Protected systems

Do not alter the approved PWA install lifecycle, service-worker/cache behaviour, customer identity and Google linking, Firestore UID-scoped reads/offline queue/retry, owner-session authorization, UploadThing owner uploader, shared Store persistence/readback, chatbot behaviour, reward-code claims, historical request/receipt snapshots or existing CRUD without an explicit product-owner instruction and a scoped regression plan.


## Performance and finance follow-through — 1 December 2026

- The global layout already mounts `@vercel/analytics/next` and `@vercel/speed-insights/next`. Do not install duplicate providers. The owner Performance area now separates Vercel aggregate pageviews/visitors from browser-local journey events.
- The owner-side Vercel traffic panel calls the Vercel Web Analytics visits/count API through an owner-session-protected server route. It requires server-only `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID` and (for team-scoped projects) `VERCEL_TEAM_ID`. The report remains explicitly unconfigured until these values are supplied and verified; no visitor totals are fabricated. Speed Insights collection remains mounted and is viewed in the Vercel project dashboard, not mixed into traffic counts.
- The top connection label now says “Offline access ready” when the service-worker shell is cached, and its disclosure states whether the browser is currently online or offline. This is a copy clarification only; PWA capture, install prompt, service worker and cache behavior are unchanged.
- Finance now includes a compact, read-only latest-20 request ledger showing original requested value, issued quote, owner-recorded cumulative payments, quoted balance and payment-history availability. It uses the existing selected-division enquiry records; no second ledger or new write path is introduced.
- Shared expenses, receipt migration, bank reconciliation and a dedicated transaction ledger remain outstanding. Do not migrate browser-local expense data automatically; design export/backup, owner-authenticated persistence and UploadThing receipt references before changing that boundary.
- Acceptance still requires deployed browser checks of online/offline disclosure, 7/30-day provider totals against Vercel Analytics, selected-division request ledger, and finance records. Build and deployed QA are not implied by this source change.
