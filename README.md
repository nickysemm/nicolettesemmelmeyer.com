# Nicolette Semmelmeyer Creative website

A static HTML/CSS website, hosted on Netlify from `nickysemm/nicolettesemmelmeyer.com`. There is no application server, visitor account system, database, or model API.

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

`site_checks.py restore` creates a ZIP of the built public site, extracts it into a separate temporary directory, and verifies every file hash. It does not touch production. Git history and Netlify deploy history preserve code and built-site versions. Contact submissions live with Formspree/Zoho and require separate export/retention decisions; there is no site database to back up.

## Monitoring and costs

The `Site uptime` workflow performs HTTP checks every six hours and on demand. This is a lightweight scheduled smoke check, not a minute-by-minute uptime SLA. Enable GitHub Actions failure emails in your own GitHub notification settings and run the workflow manually once to verify delivery. Browser error tracking and an external five-minute uptime service are not enabled.

Review Netlify usage/billing alerts, disable automatic top-ups if not wanted, and verify GitHub Actions spending limits in the owner's accounts. No paid add-on, new billing commitment, or higher spending limit is enabled by this code. Both workflows have timeouts, use read-only repository access, and cancel duplicate runs. A free plan still has usage limits.

## Security, email, and privacy

The current source is scanned for common key/token/private-key formats. This is not a complete historical secret audit. If a real secret is discovered in Git history, revoke/rotate it at its provider first, then clean affected history and coordinate with collaborators. Never paste secrets into issues or logs.

The static site has no private application endpoints, passwords, resets, account deletion, or email-verification flow. Formspree provides the submission endpoint and server-side abuse controls; the site adds a honeypot and prevents duplicate in-flight submissions. Client JavaScript cannot enforce a server-side rate limit. Review Formspree spam and domain-restriction settings in its account.

As checked November 6, 2026: Zoho MX and SPF exist; `_dmarc` was absent. Confirm the DKIM selector/value in Zoho Admin before changing DNS. A cautious initial DMARC policy can be evaluated only after legitimate senders are inventoried; do not jump directly to a reject policy. No email DNS changes were made by these source files.

The privacy notice describes the current providers and actual site behavior. Review it when providers, retention practices, advertising, or business practices change. It is not a promise of legal certification. To verify Google reporting, allow analytics on the production page and check GA4 Realtime; ordinary reports can take longer. Tag-installation tools may not see an opt-in-only tag before consent.

## Manual QA still needed

Automated checks cover source integrity and mocked contact outcomes; they do not send a real inquiry. Review the site on a real phone/tablet, with keyboard navigation and a screen reader, and under slow-network throttling. Confirm the form's real delivery to the correct mailbox with an explicitly authorized test. Check actual account-level alerts, email authentication, and budget settings before treating them as complete.
