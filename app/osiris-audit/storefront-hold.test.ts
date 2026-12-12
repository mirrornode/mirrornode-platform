import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');

// Public surfaces that offered a direct purchase before the hold.
const surfaces = [
  'app/page.tsx',
  'components/mirrornode/SurfaceHero.tsx',
  'components/mirrornode/SurfaceLaneSelector.tsx',
  'app/audit/page.tsx',
  'app/osiris-audit/page.tsx',
  'app/osiris-audit/OsirisAuditCheckoutButton.tsx',
  'app/osiris/page.tsx',
];

describe('storefront while purchases are held', () => {
  it.each(surfaces)('%s carries no purchase invitation or checkout call', (file) => {
    const src = read(file);
    expect(src).not.toMatch(/Pay \$149|Begin audit|\$149 · one-time|Osiris Audit — \$149|INITIATE AUDIT/);
    expect(src).not.toMatch(/\/api\/checkout/);
    expect(src).not.toMatch(/buy\.stripe\.com|checkout\.stripe\.com|NEXT_PUBLIC_STRIPE_CHECKOUT_URL|OSIRIS_AUDIT_PAYMENT_LINK/);
  });

  it('publishes no contact destination', () => {
    for (const file of surfaces) {
      expect(read(file)).not.toMatch(/mailto:|@[a-z0-9-]+\.[a-z]{2,}/i);
    }
  });

  it('keeps the paid-customer paths in place', () => {
    for (const p of ['app/osiris-audit/success', 'app/api/webhook/route.ts', 'app/api/osiris-audit/intake/route.ts']) {
      expect(fs.existsSync(path.join(root, p))).toBe(true);
    }
  });
});
