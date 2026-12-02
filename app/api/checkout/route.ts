import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { stripeEnv } from "@/lib/env/stripe";
import type { PilotLedgerRpcClient } from "@/lib/osiris-audit/pilotLedger";

export const runtime = "nodejs";

const CHECKOUT_HOLD_SECONDS = 32 * 60;
type ReservationRow = { outcome: string };

function firstRow<T>(data: T | T[] | null): T | null {
  if (Array.isArray(data)) return data[0] ?? null;
  return (data as T | null) ?? null;
}

function waitlistHref(): string | null {
  const email = (process.env.OSIRIS_PILOT_WAITLIST_EMAIL ?? "").trim();
  if (!/^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email)) return null;
  return "mailto:" + email + "?subject=" + encodeURIComponent("Osiris Audit pilot waitlist");
}

async function releaseReservation(
  supabase: PilotLedgerRpcClient,
  reservationId: string,
  sessionId: string | null
) {
  const { error } = await supabase.rpc("release_osiris_pilot_slot_v1", {
    p_reservation_id: reservationId,
    p_stripe_session_id: sessionId,
  });
  if (error) console.error("[checkout] Pilot reservation release failed:", error.message);
}

export async function POST(req: NextRequest) {
  let supabase: PilotLedgerRpcClient | null = null;
  let reservationId: string | null = null;
  let reservationAttempted = false;

  try {
    supabase = createClient(
      stripeEnv.SUPABASE_URL,
      stripeEnv.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    ) as unknown as PilotLedgerRpcClient;
    reservationId = randomUUID();
    const expiresAt = Math.floor(Date.now() / 1000) + CHECKOUT_HOLD_SECONDS;
    reservationAttempted = true;

    const { data, error } = await supabase.rpc("reserve_osiris_pilot_slot_v1", {
      p_reservation_id: reservationId,
      p_hold_expires_at: new Date(expiresAt * 1000).toISOString(),
    });
    const reservation = firstRow<ReservationRow>(data);

    if (error) {
      console.error("[checkout] Atomic pilot reservation failed:", error.message);
      await releaseReservation(supabase, reservationId, null);
      return NextResponse.json({ error: "Pilot availability is temporarily unavailable." }, { status: 503 });
    }
    if (reservation?.outcome === "FULL") {
      return NextResponse.json({
        code: "PILOT_FULL",
        error: "All five pilot places are currently held or filled.",
        waitlistUrl: waitlistHref(),
      }, { status: 409 });
    }
    if (reservation?.outcome !== "RESERVED") {
      console.error("[checkout] Pilot reservation returned an unexpected result.");
      await releaseReservation(supabase, reservationId, null);
      return NextResponse.json({ error: "Pilot availability is temporarily unavailable." }, { status: 503 });
    }

    let stripe: Stripe | null = null;
    let session: Stripe.Checkout.Session | null = null;
    try {
      stripe = new Stripe(stripeEnv.STRIPE_SECRET_KEY, {
        apiVersion: "2026-05-27.dahlia",
      });
      const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
      const body = (await req.json().catch(() => ({}))) as { cancelPath?: string };
      const cancelPath =
        typeof body.cancelPath === "string" && body.cancelPath.startsWith("/")
          ? body.cancelPath
          : "/audit?canceled=1";

      session = await stripe.checkout.sessions.create(
        {
          mode: "payment",
          payment_method_types: ["card"],
          line_items: [{ price: stripeEnv.STRIPE_AUDIT_PRICE_ID, quantity: 1 }],
          metadata: {
            flow: "osiris-audit-v1",
            osiris_pilot_reservation_id: reservationId,
          },
          client_reference_id: reservationId,
          expires_at: expiresAt,
          success_url: origin + "/osiris-audit/success?session_id={CHECKOUT_SESSION_ID}",
          cancel_url: origin + cancelPath,
        },
        { idempotencyKey: "osiris-pilot-" + reservationId }
      );
      if (!session.url) throw new Error("Stripe returned no Checkout URL.");

      const { data: attachData, error: attachError } = await supabase.rpc(
        "attach_osiris_pilot_session_v1",
        { p_reservation_id: reservationId, p_stripe_session_id: session.id }
      );
      const attached = firstRow<{ outcome: string }>(attachData);
      if (attachError || attached?.outcome !== "ATTACHED") {
        throw new Error("Could not attach Checkout Session to its reservation.");
      }
      return NextResponse.json({ url: session.url });
    } catch (error) {
      if (session && stripe) {
        try {
          await stripe.checkout.sessions.expire(session.id);
          await releaseReservation(supabase, reservationId, null);
        } catch (cleanupError) {
          console.error(
            "[checkout] Session cleanup failed; reservation remains held for expiry reconciliation:",
            cleanupError instanceof Error ? cleanupError.message : "Unknown error"
          );
        }
      } else {
        await releaseReservation(supabase, reservationId, null);
      }
      console.error("[checkout] Stripe Checkout initialization failed:", error instanceof Error ? error.message : "Unknown error");
      return NextResponse.json({ error: "Unable to initialize pilot checkout." }, { status: 503 });
    }
  } catch (error) {
    if (supabase && reservationId && reservationAttempted) {
      await releaseReservation(supabase, reservationId, null);
    }
    console.error("[checkout] Pilot checkout failed:", error instanceof Error ? error.message : "Unknown error");
    return NextResponse.json({ error: "Pilot checkout is temporarily unavailable." }, { status: 503 });
  }
}
