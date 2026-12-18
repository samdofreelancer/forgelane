# Project data hygiene

## Why repeated fixture projects appeared

The project API returns database rows as-is; `ProjectRepository.list()` orders by creation time and does not synthesize or duplicate records. A read-only inspection of the development API on 2026-12-18 returned 31 actual project records:

- `Board metadata`: 5 records
- `Other project`: 5 records
- `Events`: 5 records
- `Approvals`: 5 records
- `Execution lifecycle`: 5 records
- `forgelane`: 6 records

The five non-`forgelane` fixture names and five of the `forgelane` records were created on 2026-12-17 in `workspace-main`. These names map directly to project creation calls in `tests/integration/database/repositories.test.ts`. That suite intentionally supports `TEST_DATABASE_URL`, but previously left its project/task fixtures behind when pointed at a persistent external database. This is test-data leakage, not a React rendering or API list duplication issue. The remaining older `forgelane` record (2026-12-08) is not attributed to that test run and must be treated as user data.

## Prevention

The repository integration suite now tracks the exact project IDs it creates and deletes only those IDs in `afterAll`. Project foreign keys cascade from those project rows, so dependent fixtures are cleaned without broad name/date matching. This cleanup applies only to records created by the current test process.

## Existing development database cleanup

No existing project rows were deleted or modified. Before any cleanup, review candidate records by ID, name, workspace and creation timestamp against the actual database. Do not run broad deletes by project name: names are not unique and the older `forgelane` row is not established as test data. The projects page now makes repeated names explicit and exposes each record's short ID and creation date so records remain distinguishable while awaiting a deliberate cleanup decision.
