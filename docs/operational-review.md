# Practical launch review — November 6, 2026

This site sells professional creative services; it is a static portfolio and inquiry site, not a SaaS app. The useful goal is to make inquiries reliable, pages discoverable, changes reversible, and costs predictable.

## Observed on the live domain

- Apex HTTPS returned 200 from Netlify. HTTP and `www` reached the HTTPS apex. HSTS was already present.
- Both approved client quotes were present in the live home page without `hidden`. They were near the bottom. A new link near the hero makes them easier to find.
- All five pages, the stylesheet, and 34 referenced images returned 200. `robots.txt`, `sitemap.xml`, and a custom `404.html` were missing.
- Zoho MX records and an SPF record existed. A DMARC lookup returned no record. DKIM is not confirmed because its selector is account-specific.
- There were no first-party runtime package manifests, authentication endpoints, database, or model API in the inspected deployed source.

## Your checklist, applied to this business

| Item | Decision and honest completion boundary |
|---|---|
| CI/CD | Add read-only GitHub CI and a validated Netlify build. Confirm repository/host settings and make checks required separately. |
| Unit tests | Test actual logic: consent lifecycle and contact outcomes; avoid tests that merely repeat HTML. |
| Smoke tests | HTTP route, testimonial, configuration and 404 checks. Never send an inquiry just to check a page. |
| Regression tests | Keep approved quotes, navigation, pricing deadline, local assets, canonical/social metadata and structured data checked. Visual/browser regressions still need real browser QA. |
| SEO/AEO | Add canonical URLs, Open Graph, sitemap, robots and factual Organization/Person/Service structured data. No fake review stars or invented address. Clear, crawlable content is the foundation; no ranking guarantee. |
| Alerting | Provide scheduled workflow failures; account notification delivery must be enabled and tested by the owner. |
| Performance monitoring | Image-size comparison and build checks are included. A continuous field-performance dashboard is not yet configured. |
| Analytics | Connect the user-created GA4 stream, with explicit opt-in, ads off, sanitized page URLs, and inquiry events that omit form contents. Verify production traffic in Realtime after deployment. |
| Auth on every endpoint | No private site endpoints exist. Formspree's endpoint and administrator accounts remain provider-managed. |
| Dependency audit | No first-party npm/pip runtime dependencies. Pin the two official CI actions. A current-source credential scan is included; repository-history scanning is not yet verified. |
| Multiple devices | Responsive layouts exist; automated viewport review and real-device checks should be recorded separately. Do not claim physical-device testing from a desktop resize. |
| Slow networks | Smaller image copies and nonblocking Analytics help. Contact timeout/error states are tested with mocks; browser network-throttling QA remains a separate task. |
| Spend caps/billing | Review Netlify and GitHub account controls. No paid add-on or spending-limit increase was authorized or enabled. |
| Database backup/restore | No website database. Test restoration of a built-site ZIP instead; provider-held inquiries need separate exports. |
| Rollback plan | Use Netlify's known-good deploy plus a Git revert; document and smoke-check the result. No deliberate production rollback was performed. |
| Secrets/rotation | Ignore local env files and scan current source. Public GA IDs/Formspree form IDs are not passwords. Rotate real leaked credentials if found; no leak is assumed. |
| Rate limiting | Provider-side Formspree controls; a honeypot and duplicate-submit protection are added. Client-side throttling is not a security boundary. |
| Error tracking/logging | Clear contact errors and CI failure logs now. Do not log form contents. Third-party browser error reporting is optional and not enabled. |
| Uptime | A six-hour scheduled smoke check is prepared. A separate five-minute uptime service and verified alert destination remain optional. |
| Staging | Use Netlify Deploy Previews, disable Analytics, add noindex. Noindex does not make a preview private. |
| Custom domain/SSL | Already functioning on the checked domain. Preserve it. |
| SPF/DKIM/DMARC | SPF found; DKIM and legitimate senders must be verified in Zoho; DMARC absent. Account/DNS work is pending. |
| 404/500/empty/loading | Real static 404, contact sending/success/error states. Netlify owns infrastructure 500 responses; a decorative static 500 page would not fix those. No account/list empty states exist. |
| Evals/prompt injection/model fallback/token limits | No AI feature exists on this site; skip. Revisit only if a model-powered feature is intentionally added. |
| Accessibility | Preserve landmarks, labels, alt text, skip/focus links; add reduced-motion support, consent buttons and live form status. Full WCAG/screen-reader audit is not certified. |
| Privacy/terms/cookies | Add accurate provider/analytics disclosure, website terms, opt-in Analytics and persistent footer choices. Keep project contracts separate. |
| Account/data deletion/reset/verification | No visitor accounts. Inquiry correction/deletion requests go to the published business email, subject to applicable retention obligations. |
| OG images/favicon | Add social metadata using existing brand artwork; retain the current favicon. |
| Image optimization/caching | Export smaller WebP copies without changing artwork, keep originals, and set cache behavior that still permits updates. |
| README | Document hosting, GA4, tests, restore/rollback, costs, email and remaining account work. |

## Content additions worth doing next

1. Two concise client case studies: the client's need, your role, deliverables, screenshots, website link, and the approved quote. Do not invent traffic or revenue results.
2. A clear description of best-fit clients and project types. Your salon/skincare projects are strong evidence for service businesses, without needing to exclude other work.
3. A response-time expectation and sample project timeline, once you choose commitments you can reliably meet.
4. A short budget question on the inquiry form only if it would help qualification; it should be optional and match the published entry-level services.

Sources: [Google AI features guidance](https://developers.google.com/search/docs/appearance/ai-features), [Google consent mode](https://developers.google.com/tag-platform/security/guides/consent), [Google enhanced measurement](https://support.google.com/analytics/answer/9216061), [Netlify file configuration](https://docs.netlify.com/build/configure-builds/file-based-configuration/), [Netlify deploy management](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/), [Zoho DMARC](https://www.zoho.com/mail/help/adminconsole/dmarc-policy.html).
