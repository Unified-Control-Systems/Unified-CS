# Security policy

Unified-CS is a student project under development. Only the current `main` branch
receives fixes.

## Reporting a vulnerability

Do not open a public issue. If the repository's **Security** tab offers
"Report a vulnerability", use it. Otherwise contact a maintainer of the
[Unified-Control-Systems](https://github.com/Unified-Control-Systems) organization
privately.

Describe the problem, how to reproduce it, and what an attacker could do. Test only
on your own installation and never with other people's data. We cannot promise a
response time.

## Secrets

Never commit passwords, keys or `.env` files. If a secret was committed, replace it
at once; removing it from the code is not enough. The password in the development
seed is public and must not exist on a real installation.

How the system protects data is described in
[docs/security/overview.md](docs/security/overview.md).
