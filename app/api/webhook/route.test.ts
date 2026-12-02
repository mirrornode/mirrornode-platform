import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  constructEvent: vi.fn(),
  upsert: vi.fn(),
  rpc: vi.fn(),
  signature: "stripe-signature-test",
}));

vi.mock("stripe", () => ({
  default: class Stripe {
    webhooks = { constructEvent: mocks.constructEvent };
  },
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({
    from: vi.fn(() => ({ upsert: mocks.upsert })),
    rpc: mocks.rpc,
  })),
}));
vi.mock("@/lib/env/stripe", () => ({
  stripeEnv: {
    STRIPE_SECRET_KEY: "sk_test",
    STRIPE_WEBHOOK_SECRET: "whsec_test",
    SUPABASE_URL: "https://supabase.example",
    SUPABASE_SERVICE_ROLE_KEY: "service_role_test",
  },
}));

import { POST } from "./route";

function request() {
  return new Request("https://mirrornode.xyz/api/webhook", {
    method: "POST",
    headers: { "stripe-signature": mocks.signature },
    body: "signed-body",
  });
}

describe("Osiris pilot reservation webhook", () => {
  beforeEach(() => {
    mocks.constructEvent.mockReset();
    mocks.upsert.mockReset().mockResolvedValue({ error: null });
    mocks.rpc.mockReset().mockResolvedValue({ data: [{ outcome: "PAID" }], error: null });
    mocks.constructEvent.mockReturnValue({
      id: "evt_test",
      type: "checkout.session.completed",
      data: {
        object: {
          id: "cs_test_osiris",
          payment_status: "paid",
          status: "complete",
          customer: "cus_test",
          customer_details: { email: "buyer@example.com" },
          metadata: {
            flow: "osiris-audit-v1",
            osiris_pilot_reservation_id: "00000000-0000-4000-8000-000000000005",
          },
        },
      },
    });
  });

  it("marks a paid reservation before recording the purchase", async () => {
    const res = await POST(request() as never);
    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("complete_osiris_pilot_slot_v1", {
      p_reservation_id: "00000000-0000-4000-8000-000000000005",
      p_stripe_session_id: "cs_test_osiris",
    });
    expect(mocks.upsert).toHaveBeenCalled();
  });

  it("releases a hold only on the signed session-expired event", async () => {
    mocks.constructEvent.mockReturnValueOnce({
      id: "evt_expired",
      type: "checkout.session.expired",
      data: {
        object: {
          id: "cs_test_osiris",
          metadata: {
            flow: "osiris-audit-v1",
            osiris_pilot_reservation_id: "00000000-0000-4000-8000-000000000005",
          },
        },
      },
    });
    const res = await POST(request() as never);
    expect(res.status).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledWith("release_osiris_pilot_slot_v1", {
      p_reservation_id: "00000000-0000-4000-8000-000000000005",
      p_stripe_session_id: "cs_test_osiris",
    });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it("keeps a completed but unsettled checkout held instead of counting it as paid", async () => {
    mocks.constructEvent.mockReturnValueOnce({
      id: "evt_unpaid",
      type: "checkout.session.completed",
      data: { object: { id: "cs_test_osiris", payment_status: "unpaid", status: "complete",
        customer: "cus_test", customer_details: { email: "buyer@example.com" },
        metadata: { flow: "osiris-audit-v1", osiris_pilot_reservation_id: "00000000-0000-4000-8000-000000000005" } } },
    });
    const res = await POST(request() as never);
    expect(res.status).toBe(200);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns 500 on settlement failure so Stripe can retry", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: "database unavailable" } });
    const res = await POST(request() as never);
    expect(res.status).toBe(500);
    expect(mocks.upsert).not.toHaveBeenCalled();
  });
});
