# Skill Inventory

A small internal catalog for managing reusable Skills. Signed-in users can create, edit, publish, and delete Skills. Clients can fetch published Markdown content by slug.

## Stack

- Next.js 16 and React 19
- tRPC for authenticated management operations
- Drizzle ORM and PostgreSQL
- Better Auth with GitHub sign-in
- Vitest for business rule unit tests

## Run with Docker Compose

Requirements: Node.js 24+, pnpm, and Docker or Podman.

Run `docker compose up --build` and open http://localhost:3000. Compose starts PostgreSQL with a named persistent volume, waits for database readiness, applies committed Drizzle SQL migrations, and starts the app. If port 3000 is occupied, run `APP_PORT=3001 docker compose up --build` and open http://localhost:3001. Local demo credentials are configured in `compose.yaml`; change the auth secret before any deployment.

For local demos, create an account from the sign-in screen with any email address and a password of at least 8 characters. Better Auth stores the account in the local database, so this does not require GitHub OAuth. GitHub sign-in remains available when OAuth credentials are configured. Select **New skill**, save a draft, publish it, and open `/api/skills/<slug>` to see the public contract; unpublish and delete it to finish the demo.

## API

`GET /api/skills/:slug` returns `{ name, slug, description, content }` for a published Skill. Drafts and unknown slugs return `404`.

Authenticated management operations are available through tRPC at `/api/trpc` under `skill.list`, `skill.get`, `skill.create`, `skill.update`, `skill.setStatus`, and `skill.delete`.

## Verify

- `pnpm test` runs unit tests for Skill input validation and public visibility.
- `pnpm test:api` runs API integration tests against the configured PostgreSQL database. It requires the database to be running and removes its fixture rows when complete.
- `pnpm lint` runs ESLint.
- `pnpm exec tsc --noEmit` checks TypeScript.
- `pnpm build` creates a production build.

## Demo flow

Create a local account from the sign-in screen, create a Skill with a lowercase hyphenated slug and Markdown body, publish it, then open `/api/skills/<slug>` to show the client response. Unpublish it and show the endpoint returns `404`. Finish by deleting the Skill.
