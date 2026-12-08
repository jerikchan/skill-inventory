FROM node:24-alpine AS base
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ENV SKIP_ENV_VALIDATION=1
ENV BETTER_AUTH_SECRET=local-demo-secret-change-before-deployment
ENV BETTER_AUTH_URL=http://localhost:3000
ENV BETTER_AUTH_GITHUB_CLIENT_ID=build-placeholder
ENV BETTER_AUTH_GITHUB_CLIENT_SECRET=build-placeholder
ENV DATABASE_URL=postgresql://postgres:password@localhost:5432/skill_inventory
RUN pnpm build

EXPOSE 3000
CMD ["sh", "-c", "pnpm db:migrate && pnpm start"]
