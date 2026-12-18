import { beforeEach, describe, expect, it, vi } from "vitest";

const { send, state } = vi.hoisted(() => ({
  send: vi.fn(),
  state: { customerEmail: "budi@example.com" as string | null, claimed: false, owner: "user-1" as string | null },
}));

const row = {
  id: "3f2a9c1e-0000-4000-8000-000000000000",
  user_id: "user-1",
  subtotal: 59000,
  shipping_fee: 11000,
  total: 70000,
  shipping_address: { full_name: "Budi", phone: "08123", street: "Jl. Mawar 1", city: "Jakarta", province: "DKI Jakarta", postal_code: "12345" },
  courier_code: "jne",
  courier_service: "reg",
  shipping_etd: "1-2 hari",
  tracking_number: null,
  items: [{ product_name: "Baby Powder", size_label: "100ml", qty: 1, unit_price: 59000 }],
};

vi.mock("@opennextjs/cloudflare", () => ({ getCloudflareContext: () => ({ env: { EMAIL: { send } } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    auth: {
      admin: {
        getUserById: async (id: string | null) => {
          if (!id) throw new Error("Expected parameter to be UUID but is not");
          return state.customerEmail
            ? { data: { user: { email: state.customerEmail, user_metadata: {} } }, error: null }
            : { data: { user: null }, error: { message: "not found" } };
        },
      },
    },
    from: () => ({
      update: (patch: Record<string, unknown>) => ({
        eq: () => {
          if (Object.values(patch)[0] === null) {
            state.claimed = false;
            return Promise.resolve({ error: null });
          }
          return {
            is: () => ({
              select: () => ({
                maybeSingle: async () => {
                  if (state.claimed) return { data: null, error: null };
                  state.claimed = true;
                  return { data: { ...row, user_id: state.owner }, error: null };
                },
              }),
            }),
          };
        },
      }),
    }),
  }),
}));

import { ORDER_EMAIL_REPLY_TO, queueOrderEmail } from "@/lib/email/orderEmails";

const sentTo = () => send.mock.calls.map(([m]) => m.to);

describe("sending order emails", () => {
  beforeEach(() => {
    state.customerEmail = "budi@example.com";
    state.claimed = false;
    state.owner = "user-1";
    send.mockReset().mockResolvedValue(undefined);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("tells the customer and the shop about a paid order, once", async () => {
    await queueOrderEmail(row.id, "paid");
    expect(sentTo().sort()).toEqual(["budi@example.com", ORDER_EMAIL_REPLY_TO].sort());
    await queueOrderEmail(row.id, "paid");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("still tells the shop when the customer's email bounces", async () => {
    send.mockImplementation(async (m: { to: string }) => {
      if (m.to === "budi@example.com") throw new Error("rejected");
    });
    await queueOrderEmail(row.id, "paid");
    expect(sentTo()).toContain(ORDER_EMAIL_REPLY_TO);
    expect(state.claimed).toBe(false); // the customer's email can be retried
  });

  it("still tells the shop when the customer has no email address", async () => {
    state.customerEmail = null;
    await queueOrderEmail(row.id, "paid");
    expect(sentTo()).toEqual([ORDER_EMAIL_REPLY_TO]);
  });

  it("still tells the shop when the customer's account was deleted", async () => {
    state.owner = null;
    await queueOrderEmail(row.id, "paid");
    expect(sentTo()).toEqual([ORDER_EMAIL_REPLY_TO]);
  });

  it("does not bother the shop about a shipped order", async () => {
    await queueOrderEmail(row.id, "shipped");
    expect(sentTo()).toEqual(["budi@example.com"]);
  });
});
