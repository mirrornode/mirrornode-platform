/**
 * Osiris Audit v1 pilot capacity.
 *
 * One switch for the public offer. Capacity is enforced by the Operator, not
 * counted automatically: when the openings are taken, set `status` to
 * "waitlist". Checkout is then hidden and the waitlist path is shown.
 *
 * A waitlist with no contact address fails closed: it shows "full" with no
 * link, and it never falls back to checkout.
 */
export type OsirisPilotStatus = "reserving" | "waitlist";

export interface OsirisPilotConfig {
  openings: number;
  status: OsirisPilotStatus;
  waitlistEmail: string;
}

export const OSIRIS_PILOT: OsirisPilotConfig = {
  openings: 5,
  status: "reserving",
  waitlistEmail: "",
};

export type OsirisPilotCta =
  | { kind: "checkout" }
  | { kind: "waitlist"; href: string }
  | { kind: "full" };

const emailPattern = /^[^\s@<>"?&#/]+@[^\s@<>"?&#/]+\.[^\s@<>"?&#/]+$/;

export function osirisPilotCta(config: OsirisPilotConfig = OSIRIS_PILOT): OsirisPilotCta {
  if (config.status === "reserving" && Number.isInteger(config.openings) && config.openings > 0) {
    return { kind: "checkout" };
  }
  const email = config.waitlistEmail.trim();
  if (config.status === "waitlist" && emailPattern.test(email)) {
    return { kind: "waitlist", href: `mailto:${email}?subject=${encodeURIComponent("Osiris Audit pilot waitlist")}` };
  }
  return { kind: "full" };
}

export function osirisPilotLabel(config: OsirisPilotConfig = OSIRIS_PILOT): string {
  return osirisPilotCta(config).kind === "checkout"
    ? `Pilot · ${config.openings} openings`
    : "Pilot · waitlist";
}
