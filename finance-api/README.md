# finance-api

Backend API for Thogai using Fastify + Prisma + PostgreSQL.

## Setup

1. Copy env template:

```bash
cp .env.example .env
```

2. Fill `.env` with Neon `DATABASE_URL` and secrets.

3. Install dependencies:

```bash
npm install
```

4. Generate Prisma client and run migration:

```bash
npm run prisma:generate
npm run prisma:migrate -- --name init
```

5. Run API:

```bash
npm run dev
```

## Endpoints

- `GET /health`
- `POST /auth/signup`
- `POST /auth/login`
- `POST /auth/refresh`
- `POST /auth/logout`
- `GET /auth/me`
- `GET /transactions`
- `POST /transactions`
- `PATCH /transactions/:id`
- `DELETE /transactions/:id`
- `GET /finance/snapshot`
- `PUT /finance/snapshot`
- `POST /finance/snapshot/import`

## Notes

- Refresh token is stored as a secure httpOnly cookie.
- Access token is short-lived JWT (15m).
- All transaction endpoints are user-scoped.
