import { describe, expect, it, vi } from "vitest";

import {
  isEmailDomainAllowed,
  parseEmailDomains,
  resolveInitialRole,
} from "./signup-policy";

describe("parseEmailDomains", () => {
  it("returns an empty list when unset or blank", () => {
    expect(parseEmailDomains(undefined)).toEqual([]);
    expect(parseEmailDomains(" , ")).toEqual([]);
  });

  it("trims and lowercases each domain", () => {
    expect(parseEmailDomains(" Example.com,corp.example.org ,")).toEqual([
      "example.com",
      "corp.example.org",
    ]);
  });
});

describe("isEmailDomainAllowed", () => {
  it("allows every email when the allowlist is empty", () => {
    expect(isEmailDomainAllowed("anyone@anywhere.test", [])).toBe(true);
  });

  it("matches the domain case-insensitively", () => {
    expect(isEmailDomainAllowed("Alice@EXAMPLE.com", ["example.com"])).toBe(
      true,
    );
  });

  it("rejects other domains, including subdomains and suffix tricks", () => {
    const allowed = ["example.com"];
    expect(isEmailDomainAllowed("bob@other.test", allowed)).toBe(false);
    expect(isEmailDomainAllowed("bob@sub.example.com", allowed)).toBe(false);
    expect(isEmailDomainAllowed("bob@evilexample.com", allowed)).toBe(false);
  });
});

describe("resolveInitialRole", () => {
  it("promotes only the configured bootstrap email, ignoring case", async () => {
    const hasExistingUsers = vi.fn(async () => false);
    await expect(
      resolveInitialRole({
        email: "Admin@Example.com",
        bootstrapAdminEmail: "admin@example.com",
        hasExistingUsers,
      }),
    ).resolves.toBe("admin");
    await expect(
      resolveInitialRole({
        email: "first@example.com",
        bootstrapAdminEmail: "admin@example.com",
        hasExistingUsers,
      }),
    ).resolves.toBe("user");
    expect(hasExistingUsers).not.toHaveBeenCalled();
  });

  it("promotes the first user when no bootstrap email is configured", async () => {
    await expect(
      resolveInitialRole({
        email: "a@example.com",
        hasExistingUsers: async () => false,
      }),
    ).resolves.toBe("admin");
    await expect(
      resolveInitialRole({
        email: "b@example.com",
        hasExistingUsers: async () => true,
      }),
    ).resolves.toBe("user");
  });
});
