/**
 * Osiris Audit v1 commercial hold.
 *
 * While this is true, the platform starts no new Stripe Checkout Sessions and the
 * public pages show holding wording instead of a purchase button. Existing paid
 * cases are unaffected: the webhook, success page and intake keep working.
 *
 * Reopening purchases is a reviewed code change to this constant, not an
 * environment variable, so it cannot be flipped without a commit.
 */
export const OSIRIS_PURCHASE_HOLD = true as const;

export const OSIRIS_PURCHASE_HOLD_CODE = 'OSIRIS_PURCHASE_HELD' as const;

export const OSIRIS_PURCHASE_HOLD_MESSAGE =
  'Osiris Audit v1 is not accepting new purchases right now. No payment has been taken.';
