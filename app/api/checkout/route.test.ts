import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createSession: vi.fn(),
  expireSession: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock("stripe", () => ({
  default: class Stripe {
    checkout = { sessions: { create: mocks.createSession, expire: mocks.expireSession } };
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({ rpc: mocks.rpc })),
}));
vi.mock("@/lib/env/stripe", () => ({
  stripeEnv: {
    STRIPE_SECRET_KEY: "sk_test",
    STRIPE_AUDIT_PRICE_ID: "price_osiris_149",
    SUPABASE_URL: "https://supabase.example",
    SUPABASE_SERVICE_ROLE_KEY: "service_role_test",
  },
}));

import { POST } from "./route";

function request(body: unknown = {}) {
  return new Request("https://mirrornode.xyz/api/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("Osiris pilot checkout capacity", () => {
  beforeEach(() => {
    mocks.createSession.mockReset();
    mocks.expireSession.mockReset();
    mocks.rpc.mockReset();
    mocks.createSession.mockResolvedValue({
      id: "cs_test_osiris",
      url: "https://checkout.stripe.com/c/pay/cs_test_osiris",
      expires_at: Math.floor(Date.now() / 1000) + 32 * 60,
    });
    mocks.expireSession.mockResolvedValue({ id: "cs_test_osiris", status: "expired" });
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "reserve_osiris_pilot_slot_v1") return { data: [{ outcome: "RESERVED" }], error: null };
      if (name === "attach_osiris_pilot_session_v1") return { data: [{ outcome: "ATTACHED" }], error: null };
      if (name === "release_osiris_pilot_slot_v1") return { data: [{ outcome: "RELEASED" }], error: null };
      return { data: null, error: null };
    });
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.OSIRIS_PILOT_WAITLIST_EMAIL;
  });

  it("reserves before creating the Stripe session and binds the session to the hold", async () => {
    const res = await POST(request({ cancelPath: "/osiris-audit?canceled=1" }) as never);
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe("https://checkout.stripe.com/c/pay/cs_test_osiris");
    expect(mocks.rpc.mock.calls.map((call) => call[0])).toEqual([
      "reserve_osiris_pilot_slot_v1",
      "attach_osiris_pilot_session_v1",
    ]);
    expect(mocks.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        line_items: [{ price: "price_osiris_149", quantity: 1 }],
        metadata: expect.objectContaining({
          flow: "osiris-audit-v1",
          osiris_pilot_reservation_id: expect.any(String),
        }),
        client_reference_id: expect.any(String),
        expires_at: expect.any(Number),
      }),
      expect.objectContaining({ idempotencyKey: expect.stringMatching(/^osiris-pilot-/) })
    );
  });

  it("does not create a Stripe session when the atomic ledger is full", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ outcome: "FULL" }], error: null });
    process.env.OSIRIS_PILOT_WAITLIST_EMAIL = "support@example.com";
    const res = await POST(request() as never);
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.code).toBe("PILOT_FULL");
    expect(body.waitlistUrl).toBe("mailto:support@example.com?subject=Osiris%20Audit%20pilot%20waitlist");
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("does not collect or expose a waitlist address until the contact route is configured", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [{ outcome: "FULL" }], error: null });
    const res = await POST(request() as never);
    const body = await res.json();
    expect(res.status).toBe(409);
    expect(body.waitlistUrl).toBeNull();
    expect(JSON.stringify(body)).not.toContain("@");
  });

  it("fails closed when the reservation ledger is unavailable", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "unavailable" } });
    const res = await POST(request() as never);
    expect(res.status).toBe(503);
    expect(mocks.createSession).not.toHaveBeenCalled();
  });

  it("releases an unpaid hold if Stripe session creation fails", async () => {
    mocks.createSession.mockRejectedValueOnce(new Error("Stripe unavailable"));
    const res = await POST(request() as never);
    expect(res.status).toBe(503);
    expect(mocks.rpc).toHaveBeenCalledWith(
      "release_osiris_pilot_slot_v1",
      expect.objectContaining({ p_stripe_session_id: null })
    );
  });

  it("expires the Stripe session and releases the hold if ledger attachment fails", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "reserve_osiris_pilot_slot_v1") return { data: [{ outcome: "RESERVED" }], error: null };
      if (name === "attach_osiris_pilot_session_v1") return { data: null, error: { message: "write failed" } };
      return { data: [{ outcome: "RELEASED" }], error: null };
    });
    const res = await POST(request() as never);
    expect(res.status).toBe(503);
    expect(mocks.expireSession).toHaveBeenCalledWith("cs_test_osiris");
    expect(mocks.rpc).toHaveBeenCalledWith(
      "release_osiris_pilot_slot_v1",
      expect.objectContaining({ p_stripe_session_id: null })
    );
  });
});
