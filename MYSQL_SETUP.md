# MySQL Setup

## Local Setup
1. Install MySQL 8+.
2. Create database and user:

```sql
CREATE DATABASE trackella_db;
CREATE USER 'trackella'@'%' IDENTIFIED BY 'trackella';
GRANT ALL PRIVILEGES ON trackella_db.* TO 'trackella'@'%';
FLUSH PRIVILEGES;
```

3. Copy `.env.example` to `.env` and set matching DB values.
4. Run migrations: `npm run migrate`.
5. Start API with `npm run dev`.

Note: `npm run dev`/`npm start` also apply any pending migrations automatically on boot (see `initializeDatabase()` in `src/config/database.js`), so step 4 is optional for local development — it exists as an explicit, auditable step for CI/deployment pipelines where you want migrations to run (and be able to fail loudly) independently of the app process starting.

## Migrations

Schema changes are managed with [Umzug](https://github.com/sequelize/umzug) migration files in `src/migrations/`, tracked in a `schema_migrations` table.

```bash
npm run migrate          # apply all pending migrations
npm run migrate:status   # show applied vs. pending migrations
npm run migrate:down     # revert the most recent migration
```

See `docs/ARCHITECTURE.md` for why migrations were introduced and what they replaced.

## Docker Setup
Run:

```bash
docker compose up --build
```

This starts MySQL and the API with working defaults for local development.
