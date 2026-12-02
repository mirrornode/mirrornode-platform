'use client';

import { useState } from 'react';

type CheckoutResponse = {
  code?: string;
  error?: string;
  waitlistUrl?: string | null;
  url?: string;
};

export default function OsirisAuditCheckoutButton() {
  const [isLoading, setIsLoading] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const [waitlistUrl, setWaitlistUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleCheckout() {
    setError(null);
    setIsLoading(true);
    try {
      const response = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cancelPath: '/osiris-audit?canceled=1' }),
      });
      const data = (await response.json().catch(() => ({}))) as CheckoutResponse;

      if (response.status === 409 && data.code === 'PILOT_FULL') {
        setIsFull(true);
        setWaitlistUrl(data.waitlistUrl ?? null);
        return;
      }
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Checkout initialization failed.');
      }
      window.location.href = data.url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setIsLoading(false);
    }
  }

  if (isFull) {
    return waitlistUrl ? (
      <div>
        <a href={waitlistUrl} className="inline-block rounded-lg bg-cyan-200 px-4 py-3 text-sm font-semibold text-slate-950">
          Email us about the pilot waitlist
        </a>
        <p className="mt-3 text-sm text-zinc-500">All five places are currently held or filled. This opens an email draft; the site does not store your address.</p>
      </div>
    ) : (
      <p className="text-sm text-zinc-400" role="status">
        All five places are currently held or filled. The waitlist contact route is not available yet; please check back.
      </p>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleCheckout}
        disabled={isLoading}
        className="inline-block rounded-md bg-white px-6 py-3 text-base font-semibold text-black transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isLoading ? 'Opening secure checkout…' : 'Reserve a pilot place — $149'}
      </button>
      <p className="mt-2 text-xs text-zinc-500">A place is held for 32 minutes while you complete payment.</p>
      {error ? <p className="mt-3 text-sm text-red-400" role="alert">{error}</p> : null}
    </div>
  );
}
