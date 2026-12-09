FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN SKIP_ENV_VALIDATION=1 \
    BETTER_AUTH_SECRET=build-placeholder \
    BETTER_AUTH_URL=http://localhost:3000 \
    DATABASE_URL=postgresql://postgres:password@localhost:5432/skill_inventory \
    S3_ENDPOINT=http://localhost:9000 \
    S3_REGION=us-east-1 \
    S3_BUCKET=skillbox \
    S3_ACCESS_KEY_ID=build-placeholder \
    S3_SECRET_ACCESS_KEY=build-placeholder \
    S3_FORCE_PATH_STYLE=true \
    ALLOW_ANONYMOUS_READ=false \
    pnpm build

EXPOSE 3000
CMD ["sh", "-c", "pnpm db:migrate && pnpm start"]
