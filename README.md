# Jayda HIS Backend

Microservices backend for Jayda Hospital Information System (NestJS + Prisma + PostgreSQL).

## Prerequisites
- Node.js (v23 / team LTS)
- Docker Desktop
- Git & Postman

## 1. Start Local PostgreSQL
docker compose up -d
docker exec -i jayda-postgres psql -U postgres < scripts/create-local-databases.sql

## 2. Start a Service
Read docs/DEVELOPER_GUIDE.md first. To run your service:
cd services/<name>
cp .env.example .env
npm install
npx prisma migrate dev
npm run start:dev

## Git & Security Rules
- Branch naming: feat/<service>-<short-name>, fix/<service>-<short-name>, or chore/<service>-<short-name>
- Never commit .env, .env.neon, passwords, or connection strings.