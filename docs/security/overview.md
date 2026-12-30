# Security

This describes the measures in the code. To report a vulnerability, see
[SECURITY.md](../../SECURITY.md).

## Sign-in and tokens

A user signs in with organization ID, email and password, because the same email
address may exist in several organizations.

```mermaid
sequenceDiagram
    participant B as Browser
    participant W as Next.js
    participant A as API
    B->>W: Organization, email, password
    W->>A: POST /auth/login
    A-->>W: Access token (15 min), refresh token (7 days)
    W-->>B: Both as httpOnly cookies
    B->>W: Later request
    W->>A: Access token as Bearer header
    Note over W,A: When it has expired
    W->>A: POST /auth/refresh
    A-->>W: New pair, the old refresh token is used up
```

| Item          | How it is protected                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Password      | bcrypt, cost 12. At least 10 characters with a capital, a number and a special character, at most 72 bytes                                   |
| Access token  | Signed JWT with user, organization and session. It holds no permissions                                                                      |
| Refresh token | Random; only its SHA-256 hash is stored; replaced on every use                                                                               |
| Cookies       | `httpOnly`, `SameSite=Lax`, and `Secure` in production, so production needs HTTPS                                                            |
| Emailed links | Random, stored as a hash, single use. A new link replaces the earlier one. The token is after the `#`, which browsers do not send to servers |

Every request checks in the database that the session, the user and the
organization are still active. Signing out, suspending a user and ending a session
therefore work at once, not when the token expires.

If a used refresh token comes back later, it was probably copied: the session ends
and the event is audited. Parallel requests of one browser within 30 seconds get
the same new token instead.

| Link                 | Valid for  |
| -------------------- | ---------- |
| Verify email address | 24 hours   |
| Reset password       | 30 minutes |
| Accept invitation    | 7 days     |

"Forgot password" and "resend verification" answer the same for known and unknown
accounts. Changing a password ends the user's other sessions; resetting it ends
all of them.

## Tenant isolation

- The organization comes from the verified token, never from the request.
- Every query is limited to that organization, and every ID in a request body is
  checked to belong to it.
- Something in another organization is answered with 404, as if it did not exist.
- Unique keys include the organization.

This is enforced in application code. PostgreSQL row-level security is not used,
so a query that forgets the filter would not be caught by the database. The API
tests check isolation in each module.

## Permissions

Each route names the permissions it needs, and the API reads the user's
permissions from the database on every request. The web app hides what a user may
not do, but that is only a convenience. See [Roles and permissions](rbac.md).

## Rate limits

Counters are kept in Redis. If Redis is down, sign-in keeps working without
limits.

| Action                               | Limit                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| Failed sign-ins                      | 10 per account and address, and 50 per account, in 15 minutes; 100 per address in 1 minute |
| Failed refreshes                     | 10 per token and 300 per address in 1 minute                                               |
| Forgot password, resend verification | 5 per account and address and 60 per address in 15 minutes; 20 per account in 1 hour       |
| Registration                         | 10 per email address and 60 per address in 1 hour                                          |
| Invalid emailed links                | 100 per address in 1 minute                                                                |
| Wrong current password               | 10 per user in 15 minutes                                                                  |
| Inviting users                       | 100 per user in 1 hour                                                                     |
| Emailing invitations                 | 5 per recipient in 15 minutes; 100 per sender in 1 hour                                    |
| Opening reports                      | 120 per user in 1 minute                                                                   |
| Exporting reports                    | 10 per user in 1 minute                                                                    |
| Searching                            | 120 per user in 1 minute                                                                   |
| Checking or importing a file         | 20 per user in 1 minute                                                                    |
| Downloading a document as PDF        | 60 per user in 1 minute                                                                    |

"Address" is the client's IP address. Behind a proxy it is correct only if
`TRUST_PROXY` names that proxy; see the [deployment guide](../deployment.md#environment-variables).

## Browser protections

- Both apps send a content security policy, refuse to be shown inside another
  page, and turn off guessing of file types. The web app loads scripts, styles and
  data only from its own address and does not pass its addresses on to other
  sites.
- Answers of the API are not stored in caches.
- Both ask browsers to use only HTTPS from the first HTTPS visit on.
- The web app calls the API from its server, so pages of other websites are
  refused by the API unless they are listed in `CORS_ORIGINS`. Cookies are never
  accepted that way.
- The Swagger page is off in production unless `API_DOCS` is `true`.

## Files

- At most 10 MB; PDF, PNG, JPEG, WebP, plain text, DOCX and XLSX.
- Files are stored under a generated name in a folder per organization, and are
  downloaded only through the API.
- Files of employee documents also need `hr.read`.
- In exported CSV files, text that a spreadsheet would run as a formula is made
  harmless.

## Audit log

Recorded with user, time, IP address and browser where known: sign-ins and other
account events, changes to users, roles, branches, departments, custom fields and settings,
stock adjustments and transfers, sales and purchasing steps, finance accounts and
transactions, HR and CRM records, report exports, imports (with counts), and file uploads and deletions. Passwords and
tokens are never recorded. No route changes or deletes audit entries.

For HR and CRM records an entry names the fields that changed, but keeps the
values only of a status, a stage and the like. Contact details, addresses and
leave reasons stay out, because entries outlive a deleted record. An employee
appears with their code instead of their name.

Product and supplier changes, renaming the organization and
cancelling an order are not audited yet.

## Known limits

- No multi-factor authentication.
- The web app's content security policy allows inline scripts, which Next.js
  needs, so it does not stop every injected script.
- Protection against cross-site requests rests on `SameSite` cookies; there is no
  separate token.
- The type of an uploaded file is the one the client declares. Content is not
  checked or scanned for viruses.
- `GET /api/v1/health/details` is public and shows memory use and queue counts.
