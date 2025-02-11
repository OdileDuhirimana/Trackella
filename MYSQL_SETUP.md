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
4. Start API with `npm run dev`.

## Docker Setup
Run:

```bash
docker compose up --build
```

This starts MySQL and the API with working defaults for local development.
