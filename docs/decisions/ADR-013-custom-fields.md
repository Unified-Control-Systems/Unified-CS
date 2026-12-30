# ADR-013: Values of custom fields as JSON on the record

## Status

Accepted, in use.

## Context

Organizations want to record more about customers, products and employees than the
built-in fields. Each organization has other fields, so they cannot be columns.

## Decision

- An administrator defines the fields; `CustomField` holds the name, type, choices
  and whether a value is required.
- The values are in one JSON column of the record, `customFields`, by field ID.
  Renaming a field therefore changes no records.
- The API checks every value against the definition before it saves, and locks the
  record while it adds the new values to the old ones.
- A field with values can be deactivated, not deleted. Its type is fixed.

## Alternatives

- **A table with one row per value:** the database could index values and refuse
  unknown fields, but every list would need a further join.
- **A real column for each field:** would change the shared tables while the
  application runs.

## Consequences

- Lists return the values without another query.
- The database does not check the values; only the API does.
- Searching or sorting by a custom field needs an index on the JSON column first.
- Definitions can change after a value was saved. A record can keep a choice that
  is no longer offered, or lack a field that became required later.
