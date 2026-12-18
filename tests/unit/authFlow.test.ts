import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Sign-in, sign-up and the links in our emails, run through the real route
 * handlers with a pretend Supabase.
 */

const { auth, linkClientOptions, rateLimit, inserted } = vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://claripetcare.com";
  return {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      exchangeCodeForSession: vi.fn(),
      verifyOtp: vi.fn(),
    },
    linkClientOptions: [] as { auth?: { flowType?: string } }[],
    rateLimit: vi.fn(),
    inserted: [] as { table: string; row: unknown }[],
  };
});

vi.mock("@supabase/supabase-js", () => ({
  createClient: (_url: string, _key: string, options: { auth?: { flowType?: string } }) => {
    linkClientOptions.push(options);
    return { auth };
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: string) => ({
      insert: async (row: unknown) => {
        inserted.push({ table, row });
        return { error: null };
      },
    }),
  }),
}));
vi.mock("@/lib/helpers/rateLimit", () => ({ rateLimit, isRateLimited: async () => false }));
vi.mock("@/lib/helpers/turnstile", () => ({ verifyTurnstile: async () => true }));
vi.mock("@/lib/helpers/securityLog", () => ({ logSecurityEvent: async () => {} }));
vi.mock("@/lib/helpers/safeLog", () => ({ safeLog: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

import { POST as login } from "@/app/api/auth/login/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { POST as forgotPassword } from "@/app/api/auth/forgot-password/route";
import { GET as callback } from "@/app/api/auth/callback/route";
import { POST as contact } from "@/app/api/contact/route";
import { authMessage } from "@/lib/authMessages";
import { safeRedirectPath } from "@/lib/safeRedirect";
import { NextRequest } from "next/server";

const SITE = "https://claripetcare.com";
const post = (path: string, body: unknown) =>
  new Request(SITE + path, {
    method: "POST",
    headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  for (const fn of Object.values(auth)) fn.mockReset();
  linkClientOptions.length = 0;
  inserted.length = 0;
  rateLimit.mockReset().mockResolvedValue(true);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("safeRedirectPath", () => {
  it("keeps paths on this site", () => {
    for (const path of ["/", "/checkout", "/account/orders/1?pay=1#top"]) expect(safeRedirectPath(path)).toBe(path);
  });

  it("refuses every spelling of another site", () => {
    const tricks = ["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "\\/evil.com", "https://evil.com", "javascript:alert(1)", " //evil.com", "", null, undefined];
    for (const path of tricks) {
      const result = safeRedirectPath(path);
      expect(new URL(result, SITE).origin, JSON.stringify(path)).toBe(SITE);
      expect(result).toBe("/");
    }
  });
});

describe("authMessage", () => {
  it("never shows text that came from a link", () => {
    const generic = authMessage(null);
    for (const code of ["Akun Anda diblokir, hubungi 0812", "constructor", "__proto__"]) expect(authMessage(code)).toBe(generic);
  });
});

describe("login", () => {
  const attempt = (error: { status: number; code?: string }) => {
    auth.signInWithPassword.mockResolvedValue({ data: {}, error: { message: "English detail", ...error } });
    return login(post("/api/auth/login", { email: "budi@example.com", password: "salah" }));
  };
  const lockoutCounted = () => rateLimit.mock.calls.some(([key]) => String(key).startsWith("login_email_"));

  it("counts a wrong password towards the lockout", async () => {
    const res = await attempt({ status: 400, code: "invalid_credentials" });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Email atau kata sandi salah.");
    expect(lockoutCounted()).toBe(true);
  });

  it.each([
    ["Supabase is busy", { status: 429, code: "over_request_rate_limit" }],
    ["Supabase is down", { status: 503 }],
    ["the email is not confirmed yet", { status: 400, code: "email_not_confirmed" }],
  ])("does not lock the customer out when %s", async (_why, error) => {
    const res = await attempt(error);
    expect((await res.json()).error).not.toContain("English");
    expect(lockoutCounted()).toBe(false);
  });
});

describe("links in our emails", () => {
  it("work in another browser and after five minutes: no PKCE, and they land on /auth/confirm", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { id: "1" } }, error: null });
    auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    // The server may see itself under an internal address; the email must not.
    const internal = (path: string, body: unknown) =>
      new Request(`http://localhost:3000${path}`, { method: "POST", body: JSON.stringify(body) });
    await signup(internal("/api/auth/signup", { email: "budi@example.com", password: "rahasia123", full_name: "Budi" }));
    await forgotPassword(internal("/api/auth/forgot-password", { email: "budi@example.com" }));

    expect(linkClientOptions.map((o) => o.auth?.flowType)).toEqual(["implicit", "implicit"]);
    expect(auth.signUp.mock.calls[0][0].options.emailRedirectTo).toBe(`${SITE}/auth/confirm?next=%2F`);
    expect(auth.resetPasswordForEmail.mock.calls[0][1].redirectTo).toBe(`${SITE}/auth/confirm?next=%2Freset-password`);
  });

  it("do not tell who already has an account", async () => {
    const answers: string[] = [];
    for (const identities of [[{ id: "new" }], []]) {
      auth.signUp.mockResolvedValue({ data: { user: { id: "1", identities } }, error: null });
      answers.push(await (await signup(post("/api/auth/signup", { email: "budi@example.com", password: "rahasia123", full_name: "Budi" }))).text());
    }
    for (const error of [null, { status: 429, code: "over_email_send_rate_limit", message: "x" }]) {
      auth.resetPasswordForEmail.mockResolvedValue({ data: {}, error });
      answers.push(await (await forgotPassword(post("/api/auth/forgot-password", { email: "budi@example.com" }))).text());
    }
    expect(answers[0]).toBe(answers[1]);
    expect(answers[2]).toBe(answers[3]);
  });
});

describe("Google sign-in callback", () => {
  const go = async (query: string) => {
    const res = await callback(new NextRequest(`${SITE}/api/auth/callback?${query}`, { headers: { "x-forwarded-host": "claripetcare.com" } }));
    return res.headers.get("location");
  };

  it("goes where the customer was headed, but never off the site", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: null });
    expect(await go("code=abc&next=%2Fcheckout")).toBe(`${SITE}/checkout`);
    expect(await go("code=abc&next=%2F%09%2Fevil.com")).toBe(`${SITE}/`);
  });

  it("puts a code in the address, not the text it was given", async () => {
    expect(await go("error=access_denied&error_code=otp_expired&error_description=Akun+Anda+diblokir")).toBe(`${SITE}/login?error=otp_expired`);
    auth.exchangeCodeForSession.mockResolvedValue({ error: { code: "flow_state_expired", message: "invalid flow state" } });
    expect(await go("code=abc")).toBe(`${SITE}/login?error=flow_state_expired`);
  });

  it("offers a new link when a password-reset link fails", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: { code: "flow_state_expired", message: "x" } });
    expect(await go("code=abc&next=%2Freset-password")).toBe(`${SITE}/forgot-password?error=reset_link_expired`);
  });
});

describe("contact form", () => {
  it("is stored by the server, with only the form's own fields", async () => {
    const res = await contact(
      post("/api/contact", { name: "Budi", email: "budi@example.com", subject: "Pertanyaan Umum", message: "Halo", status: "archived", id: "1" }),
    );
    expect(res.status).toBe(201);
    expect(inserted).toEqual([
      { table: "contact_messages", row: { name: "Budi", email: "budi@example.com", subject: "Pertanyaan Umum", message: "Halo" } },
    ]);
  });
});
