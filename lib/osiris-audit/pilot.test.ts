import { describe, expect, it } from "vitest";
import { OSIRIS_PILOT, osirisPilotCta, osirisPilotLabel } from "./pilot";

describe("Osiris pilot capacity", () => {
  it("ships reserving five openings", () => {
    expect(OSIRIS_PILOT.openings).toBe(5);
    expect(OSIRIS_PILOT.status).toBe("reserving");
    expect(osirisPilotCta()).toEqual({ kind: "checkout" });
    expect(osirisPilotLabel()).toBe("Pilot · 5 openings");
  });

  it("shows a waitlist link instead of checkout when full", () => {
    const cta = osirisPilotCta({ openings: 5, status: "waitlist", waitlistEmail: "pilot@example.com" });
    expect(cta.kind).toBe("waitlist");
    expect(cta.kind === "waitlist" && cta.href).toBe("mailto:pilot@example.com?subject=Osiris%20Audit%20pilot%20waitlist");
    expect(osirisPilotLabel({ openings: 5, status: "waitlist", waitlistEmail: "pilot@example.com" })).toBe("Pilot · waitlist");
  });

  it("fails closed to full, never checkout, when the waitlist has no valid address", () => {
    expect(osirisPilotCta({ openings: 5, status: "waitlist", waitlistEmail: "" })).toEqual({ kind: "full" });
    expect(osirisPilotCta({ openings: 5, status: "waitlist", waitlistEmail: "not-an-email" })).toEqual({ kind: "full" });
    expect(osirisPilotCta({ openings: 5, status: "waitlist", waitlistEmail: "a@b.co?bcc=x@y.z" })).toEqual({ kind: "full" });
    expect(osirisPilotCta({ openings: 5, status: "waitlist", waitlistEmail: "a@b.co?bcc=x" })).toEqual({ kind: "full" });
  });

  it("does not offer checkout with zero or invalid openings", () => {
    expect(osirisPilotCta({ openings: 0, status: "reserving", waitlistEmail: "" })).toEqual({ kind: "full" });
    expect(osirisPilotCta({ openings: 2.5, status: "reserving", waitlistEmail: "" })).toEqual({ kind: "full" });
  });
});
