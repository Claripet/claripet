import { describe, expect, it } from "vitest";
import { buildStrictCsp } from "@/lib/csp";
import nextConfig from "@/next.config.mjs";

const hosts = (policy: string, directive: string) =>
  (policy.split("; ").find((part) => part.startsWith(`${directive} `)) ?? "").split(" ").filter((part) => /^(https|wss):/.test(part)).sort();

describe("security policies", () => {
  it("allow the same hosts site-wide and on checkout", async () => {
    const rules = await nextConfig.headers();
    const site = rules[0].headers.find((h) => h.key === "Content-Security-Policy")?.value ?? "";
    const strict = await buildStrictCsp("test");
    for (const directive of ["script-src", "connect-src", "frame-src", "img-src"]) {
      expect(hosts(strict, directive), directive).toEqual(hosts(site, directive));
    }
    expect(hosts(site, "script-src")).toContain("https://static.cloudflareinsights.com");
  });
});
