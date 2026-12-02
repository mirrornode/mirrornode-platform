/**
 * Osiris Audit v1 pilot capacity display.
 *
 * The public total is descriptive only. The atomic availability decision is
 * made by the service-side reservation ledger, never by this client config.
 */
export const OSIRIS_PILOT = {
  openings: 5,
} as const;

export function osirisPilotLabel(): string {
  return `Pilot · ${OSIRIS_PILOT.openings} places total`;
}
