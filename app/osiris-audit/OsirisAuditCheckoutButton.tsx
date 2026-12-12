import { OSIRIS_PURCHASE_HOLD_MESSAGE } from '@/lib/osiris-audit/purchase-hold';

// Commercial hold: no purchase button and no checkout request.
export default function OsirisAuditCheckoutButton() {
  return (
    <div role="status" className="rounded-md border border-zinc-700 bg-zinc-900 px-6 py-4">
      <p className="text-base font-semibold text-zinc-100">New purchases are paused</p>
      <p className="mt-2 text-sm text-zinc-400">{OSIRIS_PURCHASE_HOLD_MESSAGE}</p>
    </div>
  );
}
