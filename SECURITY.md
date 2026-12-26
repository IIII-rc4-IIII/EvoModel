# Security Policy

## Reporting a Vulnerability

If you discover a security issue in EvoModel (such as a client-side XSS vector, CSP bypass, or Firestore security rules flaw), please do **not** open a public GitHub issue.

Instead, report it privately using **GitHub Private Vulnerability Reporting** under this repository's **Security** tab. Include:

- A clear description of the issue and affected files or endpoints
- Minimal steps to reproduce
- Any suggested fix or mitigation

## Scope Notes

- EvoModel is a client-side browser application with an optional Cloud Firestore leaderboard.
- All lap physics and timing run client-side; `firestore.rules` enforces strict schema, ownership, rate-limit, and sanity-bound checks alongside Firebase App Check.
- Never commit `.env.local`, `.firebaserc`, private keys, or service account files to this repository.
