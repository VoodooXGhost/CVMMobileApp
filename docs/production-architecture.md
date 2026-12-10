# Tmcel Mobile App Production Architecture

## BlueStacks Feed Loading Failure (10 December 2026)

- The installed preview was `mz.tmcel.superapp.preview`, version
  `1.0.2-preview`, version code `10`, using the HTTPS API origin
  `https://apigw2.tmcel.mz`.
- Filtered emulator logs show login returned a token, followed immediately by a
  fatal React Native JS exception in Home: `normalizeCustomerMarketplaceOffers`
  rejected the initial undefined RTK Query result before the offers request had
  completed. The same unsafe call pattern existed in Marketplace.
- The client now treats an absent initial result or an API error as no current
  offer rows, while preserving strict validation for a completed malformed
  response. A regression test covers the initial loading state.
- A fresh BlueStacks preview is version `1.0.3-preview`, version code `11`.
  Automated tests pass. Authenticated Home/Services/Marketplace feed status and
  response shape remain under CVM-side verification; the client crash fix alone
  does not prove those feeds are healthy.
- The signed-in BlueStacks retest opened all three tabs without crashing, but
  Home and Services reported errors and Store reported separate campaign,
  offer, and catalogue errors. The CVM team was asked to correlate gateway
  outcomes. The device registration `422` is a separate POST, not evidence
  that any of the feed GETs failed for the same reason.
- The validation profile reports only allowlisted feed identifiers and HTTP
  or failure-class statuses. It does not log credentials, subscriber data,
  response bodies, or raw error messages. Production does not emit this
  diagnostic.
- On the authenticated diagnostic retest at 18:20 Africa/Maputo, the public
  gateway returned HTTP `500` for Home, campaigns, offers, and the package
  catalogue. Services shares the Home dependency. CVM must correlate the
  authenticated server exception before a fix can be verified end to end;
  anonymous `401` and health `200` do not exercise that path.
- No CVM records, campaigns, offers, customer data, purchase, or USSD state was
  changed.

## Play Internal Testing Check (8 December 2026)

- Play Console still serves internal version code `4` (`1.0.0`), released on
  24 November. The existing tester opt-in link is
  `https://play.google.com/apps/internaltest/4699236682598780879`; the signed-in
  Google account is confirmed as an opted-in tester. This link currently serves
  the older version, not the latest source changes.
- BlueStacks has package `mz.tmcel.superapp` version code `4`, installed on
  3 December. Its visible Home screen showed `160.00 MT` airtime and `4.2 GB`
  data, no campaigns, and an empty Marketplace Picks area. These displayed
  balances were not validated against a carrier API in this pass. The Store
  navigation did not respond to the attempted UI tap. This is a v4 baseline,
  not current-source Play acceptance evidence.
- Built current-source Play candidate version code `6` at
  `builds/tmcel-play-6.aab` with production runtime profile, HTTPS origin
  `https://apigw2.tmcel.mz`, target SDK `36`, and cleartext traffic disabled.
  Gradle completed successfully and `jarsigner -verify` passed. Bundle SHA-256:
  `57967fcb53df4ceebfbe0d8e9dfdbee82be7c9e6c92ec0fd52bb69a27a2ea0a9`.
  Upload certificate SHA-256 matches the registered certificate:
  `CC:6F:B2:59:4F:42:A0:54:80:E2:49:14:52:5B:94:A8:E6:A4:0F:1F:44:BB:07:79:9F:FB:FC:2A:B6:0F:D5:B1`.
  This is locally built and signed, not uploaded or published.
- The Play Console still displays `Declare your trader status`. No declaration
  was submitted. The v6 candidate is not uploaded because the CVM test hold
  remains unlifted and the production package catalogue/action-attempt routes
  are not available.
- Read-only CVM checks returned HTTP `200` for `/api/v1/health`, `404` for
  `/api/v1/mobile/v1/catalog/packages`, `404` for the checked campaign
  action-attempt route, and `401` for the authenticated campaign feed. The
  probe route's VPN provenance was not independently established; do not treat
  health success as off-VPN mobile API validation. A 1 December Tmcel email
  paused CVM testing; the 8 December response only proposed a meeting to select
  a campaign and next steps, not a lift of that hold.
- No CVM or campaign records were changed, no campaign was scheduled or
  activated, and no purchase, charge, or USSD action was initiated.

## Play Internal Test and Offer Feed Readiness (3 December 2026)

### Customer UI and data-integrity review (4 December 2026)

- Home and Marketplace consume the canonical CVM offer feed; the legacy
  seeded `ShopScreen` has been removed. There are no bundled sample product
  cards in the customer campaign/offer path.
- Marketplace now reports campaign and offer loading/errors independently
  and allows a separate retry. It omits incomplete customer copy and only
  displays explicit CVM customer terms and approved actions.
- Home and Services use the dedicated airtime/data balance response only.
  Profile snapshots and missing-value defaults are not treated as current
  carrier balances; unavailable values remain unavailable.
- Biometric wallet step-up now fails closed because this build does not include
  a real platform biometric provider. Google/MSISDN linking no longer accepts a
  fabricated OTP. These flows remain unavailable until backed by verified
  provider integrations; no synthetic assertion or OTP is accepted by the UI.
- Legacy Rewards and receive-money modules remain outside the registered
  customer navigation. The old receive-money QR mock is not reachable from the
  app's current routes.
- This client change does not make offers appear by itself. At this check,
  the strict CVM publication-feed patch is local and not deployed, and no live
  item has verified mobile-publication approval. The production Store remains
  correctly empty until CVM publishes approved records.
- Verification on this revision: `npm run ci:check`,
  `npx tsc --noEmit --pretty false`, and `git diff --check`.

- The Play-installed application was exercised in BlueStacks using the approved
  UAT account ending `6033`. Sign-in succeeded; Home and Services displayed
  matching airtime (`160.00 MT`) and data (`4.2 GB`). The Marketplace route
  opened successfully and displayed the localized empty state, not static demo
  offers. No purchase, bill payment, or USSD action was submitted.
- The installed Play internal build is package `mz.tmcel.superapp`, version
  code `4`. Its verified bundle SHA-256 is
  `1899be25692ae3a3bdd4af0a39a6c0f9bc5a28e2429b976dd4be56235a487a05`.
  Mobile source changes after that build require a new version code and the
  registered Play upload key; version `4` must not be reused.
- Built a signed version-code `5` release candidate at
  `builds/tmcel-play-5.aab`; SHA-256:
  `1758414c2b1155c3fa263361067a5b89d10bc0614948fe4baead20442b038596`.
  It passed Bundletool validation, declares package `mz.tmcel.superapp` and
  target SDK `36`, embeds `https://apigw2.tmcel.mz`, disables cleartext traffic,
  and its upload certificate matches the registered certificate fingerprint.
  All 88 bundled native libraries passed the ELF load-segment 16 KB alignment
  check; a generated universal APK passed `zipalign -c -P 16 4`. This is a
  locally verified candidate, not uploaded or rolled out to Play.
- Historical public endpoint check (4 December): `https://apigw2.tmcel.mz/api/v1/health` returned
  HTTP `403` from the public WAF with certificate verification successful.
  The direct WAF probe used the physical `en0` route, not the internal `utun4`
  VPN route. This does not establish off-VPN app readiness. Do not bypass TLS,
  embed an IP address, use HTTP, or weaken the WAF policy to work around this
  response.
- Fresh probe on 4 December 2026: ordinary DNS resolved the hostname to the
  internal address `10.100.61.36` and the TLS-verified health request returned
  HTTP `200`. A separate TLS-verified probe pinned to the public WAF
  `41.220.162.43` returned HTTP `403`. The first result is VPN/internal path
  evidence only; the public gateway remains blocked.
- The current CVM production data has no approved customer-visible commercial
  mobile offer or item-specific USSD authorization. The Store therefore stays
  empty by design until CVM records explicit visibility, active lifecycle,
  customer eligibility, authoritative charging terms, and an approved target.
  Loyalty-point redemption rows and campaign names are not substitutes for
  commercial offers or USSD approval.
- The same Play Home session showed no eligible campaigns and no static product
  cards. Its empty “Marketplace Picks” heading and category chip were removed;
  the Home shelf now renders only when normalized CVM offers exist.

### Customer Feed Normalization Guardrails

- Require an explicit positive customer-visibility marker; conflicting or
  missing visibility flags fail closed. Explicit ineligibility and known
  internal/test states are hidden.
- Preserve nested CVM visibility and eligibility evidence through the offer
  card-to-details normalization boundary, so a safe action does not disappear
  after opening details. Unknown eligibility remains details-only and never
  enables a customer action.
- Render a USSD action only when CVM explicitly marks it enabled and customer
  safe, provides a valid target, and explicitly confirms eligibility. The app
  records the attempt before OS handoff and never treats handoff as purchase
  success.
- Verification on this revision: `npm run ci:check` (23 campaign tests,
  analytics contract check, Expo config typecheck),
  `npx tsc --noEmit --pretty false`, and release bundle validation passed. The
  desktop had no ADB-connected device at this check; BlueStacks was verified
  through its visible UI.

## Customer Campaign and Offer Phone-Menu Handoff

- The app is a CVM client. Campaign and offer visibility, eligibility, lifecycle,
  and any allowed action come from the authenticated CVM feeds; the app never
  derives USSD codes from names, categories, or provider channels.
- A customer-safe action is rendered only when CVM supplies an active, visible,
  eligible item with `customer_action.enabled=true`, `customer_safe=true`,
  `type=ussd`, a label, and a valid `payload.ussd_code`.
- Home and Marketplace open the same details and confirmation flow. Cancel
  creates no CVM record. Continue first posts exactly one `campaign_id` or
  `offer_id` plus an idempotency key to
  `POST /api/v1/mobile/v1/campaign-action-attempts`.
- Only after CVM returns an attempt reference does the app call the Android
  `tel:` handler. It then best-effort PATCHes the attempt to
  `handoff_requested` or `handoff_failed` at
  `/api/v1/mobile/v1/campaign-action-attempts/{attempt_id}`.
- A successful OS handoff means only that Android accepted the dialer request.
  The app always treats purchase/activation outcome as unknown, does not show a
  purchase-success receipt, and does not add the attempt to financial activity.

## Release and Verification Requirements

- CVM must deploy Alembic revision `mobile_action_attempts_20261204`
  and both mobile-facing routes before this client flow is enabled in UAT.
- Tmcel/CVM must configure an approved target on a specific active, visible,
  eligible campaign or offer. No campaign record is changed by the mobile
  release.
- Validation is local and simulated at the OS boundary. A live USSD session or
  charge must be separately authorized by Tmcel; neither is part of CI.
- Checks: `npm run ci:check` and `npx tsc --noEmit --pretty false`.

## Customer-Safe Campaign Display

- Customer campaign cards and details must not expose CVM audience rules,
  segment names, operator campaign types, internal lifecycle labels, or
  diagnostic descriptions. The app allowlists customer categories, replaces
  eligibility explanations with generic localized wording, filters known
  internal copy from legacy/cached feeds, and omits empty descriptions.
- A campaign lifecycle status remains a feed-control field only; it is not a
  customer-facing category or label. Campaigns without an explicit customer
  title and required customer terms are omitted rather than assigned invented
  copy. Cached campaign data is normalized through the same rules before being
  rendered, and Home/Marketplace offer cards use a whitelisted display model
  rather than rendering raw feed objects.
- CVM's approved mobile projection places customer copy under
  `customer_display.summary` and `customer_display.benefit`, and expiry under
  `ends_at`. The app maps these explicitly, filters already-expired items, and
  leaves offers hidden when required customer terms are absent. No fallback
  campaign/product catalog is embedded in the customer app.
- Offers are discarded if the feed request errors, even when query caching
  retains an older payload. Offer and campaign filters use a stable `all` key
  rather than translated labels, so changing the app language cannot blank the
  list. Home's offer search filters CVM title, description, and benefit, and
  each result opens the same approved details/USSD confirmation flow.
- Customer category names and expiry dates are localized using the selected
  English or Portuguese app language; dates use Mozambique's `Africa/Maputo`
  timezone rather than the device's unrelated locale.

## Customer UI Reliability and Release State

- Home and Services now expose accessible, localized retry actions when their
  CVM-backed dashboard request fails. Services no longer shows an inert
  navigation chevron beside Recent Activity.
- Marketplace campaign bookmarks use the same local persistence and
  save/unsave analytics as Home. They are customer preferences only and do not
  mutate CVM campaign records.
- Analytics recursively removes credential/payment fields from event properties
  and context, including legacy queued events before upload or export. This is
  client-side defense in depth; server-side analytics ingestion must still
  validate and minimize collected fields.
- Home gamification is treated as actionable CVM state: omitted or incomplete
  streak, milestone, or spin-eligibility fields normalize to unavailable, and
  a reward spin is enabled only when CVM explicitly returns
  `can_spin_today: true`.
- Portuguese campaign labels use customer-facing Mozambique Portuguese
  diacritics. Campaign titles, descriptions, package terms, eligibility, and
  USSD targets remain CVM-sourced; no product/campaign demo catalog is bundled
  in Home or Marketplace.
- Mobile verification: `npm run ci:check` runs all Node contract tests under
  `tests/*.test.cjs`; the test suite and TypeScript check passed on 4 Dec 2026.
- Gateway verification on 4 Dec 2026: direct TLS-verified HTTPS to WAF
  `41.220.162.43` returned 200 from `/api/v1/health`. Protected
  `/api/v1/mobile/v1/campaigns`, `/offers`, and `/home` returned 401 without
  authentication; this does not verify customer-specific feed content.
- Tmcel's 1 Dec 2026 email put CVM testing on hold pending package
  stabilization and a joint resumption plan. No subsequent hold lift was
  verified. CVM code is pushed, but deployment, live audience membership, and
  active offer feed payloads remain unverified. Do not schedule, activate, or
  fire the three requested packages until this hold and audience/feed gates are
  resolved.
- Play Console's Internal testing track was observed at version code 4. The
  existing `tmcel-play-5.aab` is signed and targets API 36, but its compiled API
  origin was not independently verified, it predates the latest mobile source
  commit, and the Console still requires trader-status action. It is not
  evidence of a releasable current build.

## Store Package Catalogue (8 December 2026)

- Store packages are sourced from the dedicated authenticated CVM read endpoint
  `GET /api/v1/mobile/v1/catalog/packages`. This is separate from targeted
  campaign/offer feeds and from the provider-backed `/bundles` transaction
  route. The mobile client has no local fallback package list.
- The app displays only records with an explicit stable CVM ID and package
  reference, active lifecycle, mobile visibility, customer eligibility, and
  complete customer-facing title, description, benefit, validity, price, and
  currency. Feed errors hide stale cached package rows and show a retry state.
- Package actions require the existing per-record CVM approval contract for a
  customer-safe USSD target. The app records the action attempt before opening
  the phone handler; OS handoff is not represented as a completed activation or
  purchase. Packages without an approved target remain details-only.
- The CVM seed manifest now contains 73 fixed-price rows across Ilimitado,
  Pacote Jovem, Malta M, NetGiro/HAPPY HOUR (including two no-validity tiers),
  GIGA, and GIRO airtime recharge.
  This is seeded catalogue content, not a hardcoded app fallback; the feed
  remains empty until the CVM endpoint is deployed and the manifest is
  explicitly provisioned.
- Malta M and GIRO recharge are browse-only. Malta M's published menu options
  conflict (option 6 versus option 9), and its tiers differ from an older CVM
  catalogue. GIRO top-up validity is stated as unspecified because the source
  rate card does not provide it. Enable no USSD action until the source terms
  and the Malta menu are reconciled. Pacote Jovem and GIGA also remain
  browse-only until an approved activation path is available.
- Tomalá is a variable-value credit-transfer service, not a fixed-price bundle;
  it needs a separate customer-confirmed service journey before inclusion in the
  Store. Airtime/data balances remain unavailable unless supported by an
  authoritative API; USSD can provide a customer-initiated carrier self-service
  route only when CVM explicitly publishes the approved instructions. Existing
  three campaign records and their schedule/state are not modified.
- Home and Services display a balance only when the balance payload explicitly
  marks it authoritative and includes an observation time no more than five
  minutes old (with a one-minute future-clock tolerance). Otherwise the app
  shows the value as unavailable and offers a confirmed `*123#` self-service
  menu handoff. Opening the menu does not start a package activation; any
  purchase still requires customer selections and confirmation in Tmcel's menu.
- Backend publication, deployed endpoint responses, and live package visibility
  remain separate rollout checks. This mobile implementation does not seed
  production CVM records, deploy backend code, or indicate that campaigns have
  started.

## Phone Preview Build (8 December 2026)

- Built a standalone ARM64 Android preview from the current mobile source at
  `android/app/build/outputs/apk/preview/app-preview.apk`. It bundles the app
  JavaScript and targets API 36, so it does not require Metro to run.
- The preview uses package `mz.tmcel.superapp.preview` and is signed with the
  local Android debug key. It can be installed beside the Play Store package,
  but it is not a Play-uploadable build and cannot update the Play-installed
  application.
- The preview was built with the TLS-verified API origin
  `https://apigw2.tmcel.mz`; the source app configuration disables cleartext
  traffic. The health endpoint returned HTTP 200 from the build environment.
  This does not prove that login or mobile feeds work from the phone's network.
- Play Console remains unchanged at Internal testing version code 4. No upload
  was made because the registered upload-key password/configuration is not
  available to this build and the live CVM package catalogue has not yet been
  provisioned/deployed. The preview will therefore not show package rows until
  that backend gate is completed.
- The preview APK was subsequently installed on the connected Android emulator
  and launched. Visual inspection confirmed the Portuguese login screen rendered
  and the app process stayed alive; the recent log scan found no fatal app
  exception. No login, authenticated feed call, purchase, or USSD action was
  performed, so this is a startup smoke test only, not full customer-journey
  verification.

## Marketplace Usability Review (8 December 2026)

- Campaigns, customer offers, public packages, and information-only services
  remain sourced from their separate CVM API feeds. Offer cards now show the
  CVM-provided benefit alongside price and validity so customers can compare
  live offers without opening each detail view. Campaign cards also expose
  price/currency and validity when CVM supplies them. No offer values or
  campaign records are hardcoded in the app.
- Customer-facing package terms and Tomalá limits/instructions use a 14sp
  minimum text size while retaining OS font scaling. Campaign, offer, and
  package loading states expose progress semantics to assistive technology.
- CVM confirmed the campaigns/offers projections currently provide scalar
  customer copy and do not include locale negotiation or `localizations`.
  Only the information-service catalogue supports the full `pt-MZ` object
  currently consumed for Tomalá. Portuguese campaign/offer copy therefore
  remains an upstream CVM data/contract requirement; the app must not invent
  translations for customer terms.
- Mobile verification on this revision: `npm run ci:check` passed with 106
  tests; TypeScript and `git diff --check` passed. This is source verification,
  not authenticated customer-journey verification. The preview launch smoke
  test reached the Portuguese login screen on Android; no credentials were
  entered. A fresh unauthenticated gateway check on 8 Dec returned health 200,
  package catalogue 404, campaigns 401, and offers 401. The 401 results only
  confirm authentication is required, not whether the feeds work for a
  customer. Emulator network was unavailable during the UI check.

## Follow-up Reliability and Release Status (8 December 2026)

- Campaign cards now keep summary, benefit, expiry, and CTA text at a readable
  minimum size. Shared buttons expose button role and disabled state to
  assistive technology.
- The app preserves and displays the CVM-provided `customer_display.time_window`
  on campaign cards, Store details, and screen-reader labels. The label explicitly
  states that purpose and timezone are not specified; the value is not treated
  as purchase eligibility and the client makes no out-of-window activation decision.
- PIN login now fails closed if the access-token session cannot be securely
  persisted, invalidates any partially stored session, and treats remembering
  the MSISDN as optional convenience state. Protected feeds therefore do not
  appear authenticated only in memory while requests lack a stored token.
- Verification after these changes: `npm run ci:check` passes 110 tests,
  `npx tsc --noEmit --pretty false` passes, and `git diff --check` passes.
  These are source checks, not an Android device journey or live API acceptance.
- Play Internal still has v9 (version code 9); current tracked source is
  configured for v10 (version code 10), but no v10 signed AAB has been built or
  uploaded. Release signing/API-origin inputs are not available in this shell.
  The Play v9 test link is not evidence that the current source changes are on
  the tester's device.
- Current anonymous production gateway evidence remains health `200`, package
  catalogue `404`, campaigns `401`, and offers `401`. Authenticated feeds and
  the BFF-to-CVM customer journey remain unverified. The Dec 1 testing hold and
  campaign rotation/dispatch approval questions recorded above remain open;
  no campaigns, catalogue rows, or customer data were changed or dispatched.

## Cached Customer Feed Safety (8 December 2026)

- Home now retains the last successful account-scoped campaign and offer
  response during refresh and transport failure, matching Marketplace behavior.
  Cached cards are marked read-only: customer activation actions are stripped
  until the feed refresh succeeds, and the UI displays the localized stale-data
  notice. This is an in-memory RTK Query cache; persistence across app restarts
  is not claimed.
- Verification: `npm run ci:check` passes 113 tests, including the Home stale
  card regression; `git diff --check` passes. This source verification does not
  change the unresolved API deployment, authenticated UAT, Play signing, or
  campaign approval/dispatch gates above.

## Marketplace Accessibility Follow-up (8 December 2026)

- Campaign and offer transport failures are now exposed as accessibility alerts.
  The campaign details modal supports Android Back, isolates the modal from
  background accessibility navigation, and no longer fixes multiline body
  line-height against the user's system text scale.
- Verification: `npm run ci:check` passes 115 tests, including the new
  accessibility regressions; `git diff --check` passes. Device/TalkBack
  verification remains unavailable in the current BlueStacks session.

## Android Release Configuration and Preview Smoke Build (8 December 2026)

- The Android native directory is gitignored/generated. The local generated
  Gradle config and manifest were stale relative to `app.json` (version
  `1.0.0`/code `1`, debug release signing, and blocked permissions in the
  merged manifest). I corrected this local generated tree for a smoke build;
  those generated-file edits are not part of the tracked source commit. The
  approved release helper instead regenerates native files from `app.json` and
  injects a managed Play upload key in its temporary build directory.
- The standalone `.preview` variant uses a distinct package ID so it cannot
  replace the Play installation. Verified its rebuilt APK metadata (package
  `mz.tmcel.superapp.preview`, version `1.0.2-preview`, code `10`) and confirmed
  those four permissions are absent from its packaged manifest.
- `assemblePreview` succeeded and the preview APK installed on connected
  BlueStacks. The app process reached `MainActivity` and React Native logged
  `Running "main"` with no fatal exception. The emulator's System UI remains
  unresponsive in the foreground, so visual/login/Marketplace interaction could
  not be completed. This is not a Play-distributed build.
- Release-signing validation was exercised with the Android SDK configured; it
  failed closed for the absent managed upload-key inputs, as intended. The
  current host still has no keystore credentials, and no Play AAB was produced
  or uploaded. Full CI passes 115 tests; `git diff --check` passes.

## Marketplace Revalidation and Accessibility (8 December 2026)

- Marketplace now refetches its campaign, offer, and package feeds whenever the
  tab is focused and when Android returns the visible app from background. Cached
  content remains available for offline browsing, but existing stale-feed
  handling removes executable actions while a refresh is pending or fails.
- Screen-reader labels now identify the campaign attached to a bookmark and
  include the offer's visible promotion badge and discount amount. Offer copy
  itself remains CVM-owned; this change adds no offer names, prices, or terms to
  the client.
- Review follow-ups remain: CVM must supply approved Portuguese campaign/offer
  copy; Marketplace list rendering should be revisited if the
  live feed grows beyond its current expected size; and authenticated feed/BFF
  routing must be verified against the deployed topology.
- Verification: `npm run ci:check` passes 118 tests, `npx tsc --noEmit
  --pretty false` passes, and `git diff --check` passes. This is source-level
  verification only. The production package route still returns 404 anonymously,
  campaigns/offers require authentication; the approved UAT session is not
  provisioned in the checked release environment; and Play signing/release gates
  remain unresolved.

## CVM-Provided Customer Localizations (8 December 2026)

- The mobile normalizer now selects a complete `en` or `pt-MZ` block from the
  CVM-provided `localizations` map, with fallback only to a complete declared
  `default_locale` block. It never translates or combines partial fields, and
  localization cannot change canonical price, currency, eligibility, action
  type, or USSD target. Offer restrictions and approved action instructions are
  included where supplied.
- Matching CVM source contract was pushed as `39a6a2f`; its serializer and
  campaign/offer projection tests require complete approved `en` and `pt-MZ`
  blocks and fail closed on partial/unsupported content. No translation text or
  live records were added. Tmcel must still provide and approve actual localized
  campaign/offer copy before those records can appear in the feed.
- Mobile source commit `1fa7511` passed the GitHub Actions `mobile-app-ci` run
  and local TypeScript/123-test checks. This does not verify an authenticated
  deployed feed, customer journey, or Play-distributed artifact.

## UAT Approval and Dev Preflight (8 December 2026)

- Kat confirmed UAT approval. This authorizes the approved UAT scope but does not
  itself provision a bearer session or authorize campaign dispatch/Production
  release. No managed UAT token/session or SSH identity was present in the
  checked environment; no default credentials or login POST were attempted.
- Anonymous direct Dev GETs through the documented Nginx-to-CVM route returned
  health `200`, package catalogue `401`, campaigns `401`, and offers `401`. This
  confirms protected routes are reachable, but authenticated payloads/counts and
  the deployed revision/migration remain unverified.
- Production anonymous checks remain health `200`, package catalogue `404`,
  campaigns `401`, and offers `401`. No backend deployment or migration was
  performed.
- The release review found an existing signed v9/code 9 AAB and internal tester
  opt-in link, but no current-source v10/code 10 AAB. Managed signing inputs and
  a confirmed UAT API origin are not available in the checked environment. The
  Play upload path remains blocked pending those release-owner inputs.
