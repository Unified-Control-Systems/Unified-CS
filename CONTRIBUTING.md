# Contributing

1. Set the project up as described in the [README](README.md#getting-started).
2. Create a branch from `main`: `feat/...`, `fix/...`, `refactor/...`, `test/...`
   or `docs/...`.
3. Make one change per pull request, with its tests and documentation.
4. Run the checks in the [testing guide](docs/testing.md#other-checks).
5. Open a pull request to `main`. Say what changed, why, and how you tested it;
   add screenshots for a changed screen and name any breaking change.
6. Merge when CI passes and someone else has reviewed it.

Commit messages follow this form: `feat(sales): add order cancellation`.

## Rules for code

- Take the organization from the signed-in user, never from the request, and
  limit every query to it.
- Put `@RequirePermissions(...)` on every route behind `PermissionsGuard`.
- Change stock only through the stock ledger service.
- Do related changes in one transaction, and lock rows before checking a limit.
- Validate input in a DTO.
- Never commit secrets or a `.env` file.
- Do not edit a migration that others have applied; add a new one.

Which document to update is listed in the
[documentation index](docs/README.md#keeping-it-current).
