# Schools CSV (deployed with the API)

Place **`universities_catalog.csv`** here for Render and production imports.

```bash
cd api
pnpm run import:universities
# or: pnpm run import:universities data/universities_catalog.csv
```

`POST /api/v1/schools/import/csv` (admin) uses the same default path.