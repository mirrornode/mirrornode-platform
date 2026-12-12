import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  constructed: vi.fn(),
  createSession: vi.fn(),
  envRead: vi.fn(),
}));

vi.mock('stripe', () => ({
  default: class Stripe {
    constructor(...args: unknown[]) {
      mocks.constructed(...args);
    }
    checkout = { sessions: { create: mocks.createSession } };
  },
}));

vi.mock('@/lib/env/stripe', () => ({
  stripeEnv: {
    get STRIPE_SECRET_KEY() { mocks.envRead('STRIPE_SECRET_KEY'); return 'sk_test'; },
    get STRIPE_AUDIT_PRICE_ID() { mocks.envRead('STRIPE_AUDIT_PRICE_ID'); return 'price_osiris_149'; },
  },
}));

import { POST } from './route';
import { OSIRIS_PURCHASE_HOLD } from '@/lib/osiris-audit/purchase-hold';

function request(body: unknown = {}) {
  return new Request('https://mirrornode.xyz/api/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/checkout while purchases are held', () => {
  beforeEach(() => {
    mocks.constructed.mockReset();
    mocks.createSession.mockReset();
    mocks.envRead.mockReset();
    mocks.createSession.mockResolvedValue({ id: 'cs_test_should_not_exist', url: 'https://checkout.stripe.com/c/pay/x' });
  });

  it('ships with the hold on', () => {
    expect(OSIRIS_PURCHASE_HOLD).toBe(true);
  });

  it('returns a controlled held response with no session URL', async () => {
    const res = await POST(request({ cancelPath: '/osiris-audit?canceled=1' }) as never);
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(body).toEqual({
      held: true,
      code: 'OSIRIS_PURCHASE_HELD',
      message: 'Osiris Audit v1 is not accepting new purchases right now. No payment has been taken.',
    });
    expect(body).not.toHaveProperty('url');
  });

  it('makes zero Stripe calls: no client, no env read, no session creation', async () => {
    for (const b of [{}, { cancelPath: '/audit' }, { cancelPath: 'https://evil.example/' }, 'not json']) {
      await POST(request(b) as never);
    }
    expect(mocks.constructed).not.toHaveBeenCalled();
    expect(mocks.envRead).not.toHaveBeenCalled();
    expect(mocks.createSession).not.toHaveBeenCalled();
  });
});
