# API contracts

This directory is the shared source of truth for the backend API contract.

- `openapi.json` is generated from the FastAPI application.
- `schema.d.ts` is generated from `openapi.json` with `openapi-typescript`.

Both files are committed so the admin and mobile apps can typecheck without a
running backend. Do not edit either file by hand.

## Regenerate

From the repository root:

```bash
make contracts

# or run the steps directly
cd backend
python scripts/dump_openapi.py > ../contracts/openapi.json

cd ../admin
npm run api:types
```

`npm run api:types` in `mobile/` uses the same input and output paths, so either
app can regenerate the shared types after the snapshot changes.

## Drift check

CI runs the same generation steps and fails if either generated file changes:

```bash
git diff --exit-code -- contracts/openapi.json contracts/schema.d.ts
```

If the generated files change, commit them with the backend change that caused
the contract update.
