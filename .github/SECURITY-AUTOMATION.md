# Security automation policy

This repository uses supervised security automation.

## Automated checks

- CodeQL analyzes JavaScript and TypeScript on pull requests, pushes to the default branch, and weekly.
- Dependency Review rejects pull requests that introduce dependencies with known high or critical vulnerabilities.
- Dependabot already updates npm dependencies weekly and GitHub Actions monthly.
- The existing CI workflow remains mandatory evidence: dependency audit, lint, TypeScript, tests, and the project's existing build/SEO workflows.

## Supervised remediation rules

1. Security findings must be triaged by severity and exploitability.
2. An agent may investigate, prepare a patch on a dedicated branch, add regression tests, and open a pull request.
3. No agent may merge a security patch or deploy it to production without explicit human approval.
4. No automated agent may alter production payment settings, payment-provider credentials, database contents, admin access, or financial business rules.
5. For payment, subscription, authentication, authorization, session, fraud-lockout, and order-fulfilment changes, require human review plus targeted regression tests.
6. Do not automatically dismiss alerts or add broad suppressions. Every suppression must be narrow, documented, justified, and time-bounded.
7. Security tests and scanners must run only against Preview, staging, or other explicitly authorized test targets. Never run destructive penetration tests against production.
8. Findings involving suspected active exploitation must trigger an alert and safe containment; code remediation remains a reviewed pull request.

## Business-critical invariants

- Manual payment methods remain disabled unless explicitly enabled by an authorized administrator.
- Payment proof submission remains optional; administrative verification is required before fulfilment where the payment rail requires manual review.
- The USD 25 cap applies only to manual orders in the digital-code shop, not subscriptions or web projects.
- Three consecutive failed attempts trigger the configured persistent lockout; only an authorized administrator can reactivate an account.
- A payment confirmation must be verified server-side and protected against replay before any fulfilment.

## Limitations

Static analysis does not prove that the application is secure. Continue runtime testing, API authorization tests, dependency review, secret scanning, firewall monitoring, backup verification, and incident-response exercises.
