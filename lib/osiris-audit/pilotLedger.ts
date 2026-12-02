/**
 * Narrow typed contract for the Osiris pilot ledger RPCs.
 * Replace this adapter with generated Supabase Database types when available.
 */
export type PilotLedgerOutcome = {
  outcome: string;
};

type PilotLedgerRpcArgs = {
  reserve_osiris_pilot_slot_v1: {
    p_reservation_id: string;
    p_hold_expires_at: string;
  };
  attach_osiris_pilot_session_v1: {
    p_reservation_id: string;
    p_stripe_session_id: string;
  };
  complete_osiris_pilot_slot_v1: {
    p_reservation_id: string;
    p_stripe_session_id: string;
  };
  release_osiris_pilot_slot_v1: {
    p_reservation_id: string;
    p_stripe_session_id: string | null;
  };
};

export type PilotLedgerRpcClient = {
  rpc<Name extends keyof PilotLedgerRpcArgs>(
    name: Name,
    args: PilotLedgerRpcArgs[Name],
  ): Promise<{
    data: PilotLedgerOutcome[] | null;
    error: { message: string } | null;
  }>;
};
