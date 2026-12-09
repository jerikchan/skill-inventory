<p align="left">
  <img src="./public/logo.svg" alt="Skillbox logo" width="64" height="64" />
</p>

# Skillbox (`skbox`)

Skillbox (`skbox`) is a self-hosted Agent Skill Registry for internal teams. Team members create, edit, publish, and version reusable Agent Skills in a web interface. Internal plugins, agents, and clients read published Skill packages through a read-only HTTP API.

> Project status. The repository currently runs the initial single-Markdown prototype in `compose.yaml`. The full MVP architecture (structured Agent Skill packages, immutable versions, `skbox-v1` package hashing, S3 object storage, read-only PATs, and `/api/v1` with OpenAPI 3.1) is specified in [docs/requirements.md](./docs/requirements.md) and [docs/design.md](./docs/design.md).

## Why Skillbox

Teams adopt coding agents and internal automation quickly, then hit the same distribution problem. Prompts and helper scripts scatter across wikis, chat threads, and personal folders. Skillbox gives your organization one internal registry with clear ownership, immutable releases, and a stable HTTP API for plugins.

## Planned MVP capabilities

- Structured Agent Skill packages with `SKILL.md` frontmatter validation, path safety checks, and deterministic `skbox-v1` SHA-256 package hashing.
- Web file-tree editing, ZIP import with atomic draft replacement, and byte-exact ZIP export.
- Immutable semantic versions (`MAJOR.MINOR.PATCH`), `latest` channel rollback, version deprecation, draft deletion, and Skill archiving.
- Zero-friction collaboration with per-Skill `Owner` and `Collaborator` roles plus global `Admin` governance.
- Content-addressed file storage backed by any S3-compatible store (RustFS in local Docker Compose, or AWS S3, Cloudflare R2, and Alibaba Cloud OSS in production).
- Read-only `/api/v1` HTTP API with `skbox_pat_` personal access tokens, optional anonymous read mode, immutable file caching, and an OpenAPI 3.1 schema at `/api/v1/openapi.json`.

Phase 2 adds team spaces, multi-round review workflows, the `skbox` CLI with lockfiles, GitHub import, and emergency yanking. See [docs/requirements.md](./docs/requirements.md) for the full roadmap.

## Tech stack

- Next.js 16 and React 19
- tRPC v11 for authenticated web mutations and queries
- Hono for the read-only `/api/v1` REST API and OpenAPI schema
- Drizzle ORM and PostgreSQL 17
- Better Auth with email and password or GitHub OAuth
- S3-compatible object storage (RustFS locally)
- Vitest for unit and API integration tests

## Run locally with Docker Compose

Requirements include Node.js 24+, pnpm, and Docker or Podman.

Start the stack with one command:

```bash
docker compose up --build
```

Open `http://localhost:3000`. Docker Compose starts PostgreSQL and RustFS (S3-compatible object storage) with persistent volumes, initializes the `skillbox` bucket, waits for readiness, applies Drizzle SQL migrations, and starts the web app. If port `3000` is busy, override it with `APP_PORT=3001 docker compose up --build`.

Change `BETTER_AUTH_SECRET` in `compose.yaml` before deploying outside local development.

## Local demo walkthrough (current prototype)

1. Open the sign-in screen and register with any email address and a password of at least 8 characters. GitHub OAuth works when `BETTER_AUTH_GITHUB_CLIENT_ID` and `BETTER_AUTH_GITHUB_CLIENT_SECRET` are configured.
2. Create a Skill with a lowercase hyphenated slug and Markdown body, save the draft, and publish it.
3. Request `GET /api/skills/<slug>` to inspect the published JSON payload.
4. Unpublish or delete the Skill and verify that `GET /api/skills/<slug>` returns `404`.

## Verification commands

Run these checks from the repository root:

```bash
pnpm check      # ESLint and TypeScript typecheck
pnpm test       # Unit tests
pnpm test:api   # API integration tests (requires running PostgreSQL)
pnpm build      # Production Next.js build
```

## Documentation

- [Product requirements and roadmap (v0.5)](./docs/requirements.md)
- [Architecture and technical design (v1.0)](./docs/design.md)
