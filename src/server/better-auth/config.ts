import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { github, type GithubOptions } from "better-auth/social-providers";

import { env } from "~/env";
import { db } from "~/server/db";
import {
  createUserCreateHook,
  isGithubOrgMember,
  parseEmailDomains,
  trackTransactions,
  type Database,
  type SignupPolicy,
} from "./signup-policy";

interface GithubConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly allowedOrg?: string;
}

export interface AuthConfig {
  readonly db: Database;
  readonly baseURL: string;
  readonly github?: GithubConfig;
  readonly policy: SignupPolicy;
}

function githubOptions({
  allowedOrg,
  ...credentials
}: GithubConfig): GithubOptions {
  if (!allowedOrg) return credentials;
  const defaultProvider = github(credentials);
  return {
    ...credentials,
    scope: ["read:org"],
    getUserInfo: async (token) => {
      if (
        !token.accessToken ||
        !(await isGithubOrgMember(token.accessToken, allowedOrg))
      ) {
        return null;
      }
      return defaultProvider.getUserInfo(token);
    },
  };
}

export function createAuth(config: AuthConfig) {
  const tracked = trackTransactions(config.db);
  return betterAuth({
    baseURL: config.baseURL,
    database: drizzleAdapter(tracked.db, { provider: "pg", transaction: true }),
    emailAndPassword: {
      enabled: true,
    },
    socialProviders: config.github
      ? { github: githubOptions(config.github) }
      : {},
    user: {
      additionalFields: {
        role: { type: "string", defaultValue: "user", input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: createUserCreateHook({
            db: config.db,
            currentTransaction: tracked.currentTransaction,
            policy: config.policy,
          }),
        },
      },
    },
  });
}

export const auth = createAuth({
  db,
  baseURL: env.BETTER_AUTH_URL,
  github:
    env.BETTER_AUTH_GITHUB_CLIENT_ID && env.BETTER_AUTH_GITHUB_CLIENT_SECRET
      ? {
          clientId: env.BETTER_AUTH_GITHUB_CLIENT_ID,
          clientSecret: env.BETTER_AUTH_GITHUB_CLIENT_SECRET,
          allowedOrg: env.ALLOWED_GITHUB_ORG,
        }
      : undefined,
  policy: {
    bootstrapAdminEmail: env.BOOTSTRAP_ADMIN_EMAIL,
    allowedEmailDomains: parseEmailDomains(env.ALLOWED_EMAIL_DOMAINS),
  },
});

export type Session = typeof auth.$Infer.Session;
