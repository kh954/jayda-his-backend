# Jayda HIS Backend

Microservices backend for the Jayda Hospital Information System (NestJS + Prisma + PostgreSQL). One PostgreSQL database per service.

**New developer? Read `docs/DEVELOPER_GUIDE.md` first.**

## Prerequisites
- Node.js 24 (see `.nvmrc`)
- Docker Desktop, Git, VS Code, Postman

## 1. Start local PostgreSQL (once)

```bash
docker compose up -d
```

Create the roles and databases (edit `scripts/create-local-databases.sql` to keep only your services, or run it all):

- **Windows PowerShell:** `Get-Content scripts/create-local-databases.sql | docker exec -i jayda-postgres psql -U postgres`
- **Mac / Linux / Git Bash:** `docker exec -i jayda-postgres psql -U postgres < scripts/create-local-databases.sql`

## 2. Start a service

```bash
cd services/<name>
cp .env.example .env        # PowerShell: Copy-Item .env.example .env
npm install
npx prisma migrate dev
npm run start:dev
```

New service? Copy `service-template/` to `services/<name>/` and follow its README.

## Git and security rules
- Branch names: `feat/<service>-<short-name>`, `fix/<service>-<short-name>`, `chore/<service>-<short-name>`
- Work only inside your own `services/<name>/` folders. One pull request, one review.
- Never commit `.env`, `.env.neon`, passwords or connection strings.
- Neon (cloud) holds synthetic data only. Real patient data lives only on the hospital server.
