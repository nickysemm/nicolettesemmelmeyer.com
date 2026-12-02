# Nicolette Semmelmeyer Creative website

Marketing pages use static HTML/CSS on Netlify from `nickysemm/nicolettesemmelmeyer.com`. The private client area uses Supabase Auth, a Postgres project directory and private Storage. There is no model API.

## Important business settings

- Production: https://nicolettesemmelmeyer.com/; `www` and HTTP redirect to HTTPS.
- Contact: `hello@nicolettesemmelmeyer.com`; the existing Formspree form is retained.
- GA4 web stream: `G-K8C2Q0FCG1`. This is public configuration, not a secret. It belongs in `site-config.js`; never add account credentials or Measurement Protocol secrets.
- GA runs only after analytics consent. Ads, Google signals, and ad personalization are disabled in the tag configuration. The stream's enhanced automatic measurement was turned off in Analytics. The site sends page visits, chosen portfolio/contact-link clicks, and a lead event only after a confirmed successful inquiry submission. It does not send inquiry fields or URL query strings.
- Both Danielle and Adele testimonials were approved according to the site owner and must remain visible. The hero links directly to that section.
- Website intro pricing ends January 31, 2027 Pacific; the existing dated price-switching script is retained. Review offers before that date.

## Files and local checks

Public pages: `index.html`, `about.html`, `services.html`, `portfolio.html`, `contact.html`, `privacy.html`, `terms.html`, `404.html`. Original styling remains in `styles/style.css`; consent and policy styling is in `site-foundation.css`.

`analytics.js` handles visitor choices. `contact.js` adds delivery/loading/error states while preserving an ordinary Formspree POST when JavaScript is unavailable. `images/optimized-*.webp` are smaller copies of existing artwork; originals are retained. Privacy choices remain available in every footer.

No npm or pip install is needed for the site or checks:

```sh
python3 site_checks.py check
node --test site-tests.cjs
python3 site_checks.py build
python3 site_checks.py restore
python3 site_checks.py smoke --url https://nicolettesemmelmeyer.com
```

The build copies an explicit public-file list into `dist/`; source, tests, README, old update installers, archives, and credentials are not part of the published directory. `dist/` is generated and ignored by Git. New public files must be added to `PUBLIC_FILES` in `site_checks.py`.

## Deploy, previews, and rollback

Netlify reads `netlify.toml`, validates the source, and publishes `dist/`. Production follows `main`. Pull-request and branch deploy contexts disable Analytics and add `noindex`; a preview URL is not private access control, so never put private client information in a preview.

Use a pull request for future changes so CI and the Netlify Deploy Preview can be reviewed before merging. The `Site checks` workflow runs structure/SEO checks, consent/contact tests, build, and backup-restoration verification. The repository owner can make it a required check in branch protection; that setting is not changed by these files.

For a bad deploy, open the Netlify project's deploy history, choose a known-good published deploy, and publish that deploy. Then revert the faulty Git commit through a new commit/PR so the next automatic deploy does not reintroduce it. Do not force-push or delete history. Re-run the live smoke check after rollback.

`site_checks.py restore` creates a ZIP of the built public site, extracts it into a separate temporary directory, and verifies every file hash. It does not touch production. Git history and Netlify deploy history preserve code and built-site versions. Contact submissions live with Formspree/Zoho and require separate export/retention decisions; the Supabase client project directory and private files now need their own exports/backups. The built-site ZIP does not contain client data.

## Monitoring and costs

The `Site uptime` workflow performs HTTP checks every six hours and on demand. This is a lightweight scheduled smoke check, not a minute-by-minute uptime SLA. Enable GitHub Actions failure emails in your own GitHub notification settings and run the workflow manually once to verify delivery. Browser error tracking and an external five-minute uptime service are not enabled.

Review Netlify usage/billing alerts, disable automatic top-ups if not wanted, and verify GitHub Actions spending limits in the owner's accounts. No paid add-on, new billing commitment, or higher spending limit is enabled by this code. Both workflows have timeouts, use read-only repository access, and cancel duplicate runs. A free plan still has usage limits.

## Security, email, and privacy

The current source is scanned for common key/token/private-key formats. This is not a complete historical secret audit. If a real secret is discovered in Git history, revoke/rotate it at its provider first, then clean affected history and coordinate with collaborators. Never paste secrets into issues or logs.

The marketing pages have no visitor accounts. The client portal now has invite-only email sign-in and backend access rules; its setup and retention responsibilities are documented below. Formspree provides the submission endpoint and server-side abuse controls; the site adds a honeypot and prevents duplicate in-flight submissions. Client JavaScript cannot enforce a server-side rate limit. Review Formspree spam and domain-restriction settings in its account.

As checked November 6, 2026: Zoho MX and SPF exist; `_dmarc` was absent. Confirm the DKIM selector/value in Zoho Admin before changing DNS. A cautious initial DMARC policy can be evaluated only after legitimate senders are inventoried; do not jump directly to a reject policy. No email DNS changes were made by these source files.

The privacy notice describes the current providers and actual site behavior. Review it when providers, retention practices, advertising, or business practices change. It is not a promise of legal certification. To verify Google reporting, allow analytics on the production page and check GA4 Realtime; ordinary reports can take longer. Tag-installation tools may not see an opt-in-only tag before consent.

## Manual QA still needed

Automated checks cover source integrity and mocked contact outcomes; they do not send a real inquiry. Review the site on a real phone/tablet, with keyboard navigation and a screen reader, and under slow-network throttling. Confirm the form's real delivery to the correct mailbox with an explicitly authorized test. Check actual account-level alerts, email authentication, and budget settings before treating them as complete.


## Private client portal

Visit https://nicolettesemmelmeyer.com/client-login. Studio administrator: `hello@nicolettesemmelmeyer.com`. Sign in using a private email link; no client password is collected. The owner invitation was sent using the configured Zoho SMTP sender. Supabase Site URL is the production client-login page. Keep public sign-ups disabled after the owner account is invited; the studio invitation function creates client accounts.

1. Sign in with the studio email and open **Studio tools**.
2. Enter the client name, their email, and the project name; choose **Create private project**.
3. Open the project and choose **Send client invitation**. This sends an email only after a separate confirmation.
4. Clients sign in with their invited email, upload to **Client uploads**, and download files shared with their project.
5. As the studio, use **Share as → For review / Final files** when uploading drafts or deliverables.
6. **Archive project** closes client access without deleting files; reopening restores it. Already issued download links expire within 60 seconds.

In **Project payments**, paste a separate Stripe hosted invoice URL for the deposit or final balance and save. The links appear only for members of the active project. Create and manage invoices, payment status, and receipts in Stripe. Clearing a field or archiving a project hides its link in the portal. If a customer already has the Stripe URL, manage or void the invoice in Stripe itself. Keep invoice links out of GitHub and logs.

For in-portal card payment, create and finalize a USD invoice in Stripe with **Send invoice** collection and card payments enabled. Use the same customer email in Stripe and the portal. The portal verifies the signed-in project's saved link, then uses the invoice's existing Stripe payment intent and amount due. The Stripe invoice link still works for other payment methods, partially paid invoices, and invoices the portal cannot match.

Set these Netlify environment variables in the Functions scope. Use separate values per context and redeploy after changes.

- `STRIPE_CHECKOUT_KEY`: a restricted Stripe key with **Customers: Read** and **Invoices: Read**. Set it as a secret with a live value for Production and a sandbox value for a test context.
- `STRIPE_DIRECT_PAYMENT_KEY`: a separate restricted Stripe key with **Payment Intents: Write**, with other permissions set to **None**. Store it as a secret with a live value for Production and a sandbox value for a test context. Direct payments use the client’s entered amount in USD and are tagged in Stripe with the selected project ID. Use the invoice flow for any amount already invoiced.
- `STRIPE_PUBLISHABLE_KEY`: the publishable key from the same Stripe account and mode.
- `PORTAL_SUPABASE_KEY`: the public publishable or legacy anon key for the existing Supabase project, matching `portal-config.js`. The function uses the signed-in client's token and existing project access rules.

Before releasing, verify in Stripe sandbox that a signed-in client can pay their assigned invoice and that Stripe marks that same invoice paid. Never test with a real charge without explicit approval.

`portal-payment-safeguards.sql` adds the invoice fields and upload rules to the initial schema. Apply it through the hosted migration workflow before releasing the corresponding portal code.

`portal-config.js` contains only the public project URL/key. The service-role key stays in the Supabase Edge Function environment and must never go into GitHub or a browser. `portal-invite.ts` verifies the caller's identity and studio role itself before reading the saved project recipient and sending any invitation. Its gateway JWT check is disabled because the function validates modern tokens using Auth; it does not allow unauthenticated invitations.

`portal-schema.sql` is the initial schema already applied to the hosted project. Do not re-run it against a populated project. Migrations are tracked in Supabase. `portal-policy-tests.sql` uses synthetic claims and transactional fixture metadata to verify database policies, then rolls back every fixture. It must be run only against a known test-safe project. It is not an end-to-end login or mail-delivery test. The initial tests ran before any real client project was added.

Backend rules enforce project membership by the verified account email, not a browser filter or editable profile metadata. Private bucket: `client-projects`; paths: `project-id/uploads|review|final/unique-id--filename`. Clients cannot create/edit project records, upload into someone else's project, or label uploads as final studio deliverables. No public file URLs are generated. File downloads use 60-second signed attachment URLs. Clients request deletion/account closure through the studio email; there is no self-service deletion flow yet.

The client area loads no Analytics. Sessions are kept in browser-tab session storage and cleared on sign-out/tab closure. Do not log tokens, file paths, client emails, or file contents. Deploy Previews disable portal configuration so a review build cannot operate on production client data. Private-page headers include `no-store`, `noindex`, no referrer and a restricted Content Security Policy.

### Limits and operation

Supabase Free includes 1 GB storage, a 50 MB per-file limit, and limited bandwidth; projects can pause after a week of inactivity. Check usage before onboarding large projects. This portal is not unlimited free storage. Keep original project materials backed up outside Supabase; database and file backups are separate from the website-source ZIP. Export the project directory and download private files through authorized access, record file hashes, and verify restoration into a separate private test project before treating backups as verified. Database/file backup automation and a full disaster recovery rehearsal are not configured.

Zoho credentials are entered directly into Supabase SMTP settings, never stored in this repository. If the mailbox credential changes, update the SMTP setting and test an owner sign-in email. Keep SPF/DKIM/DMARC sender checks on the maintenance list. Supabase's current SMTP rate limit is 30 messages/hour after custom SMTP activation; review it as legitimate client volume grows.

Before a public client rollout, complete one owner sign-in and a real upload/download, then a second owned client account check. Automated UI tests use mocks; database tests verify actual RLS with synthetic roles. These checks do not certify a full security audit. Paid upgrades, extra administrators and invitations to real clients require the studio owner's explicit choice.
