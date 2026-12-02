import { describe, expect, it } from "vitest";
import { OSIRIS_PILOT, osirisPilotLabel } from "./pilot";

describe("Osiris pilot display", () => {
  it("states the five-place total without claiming live availability", () => {
    expect(OSIRIS_PILOT.openings).toBe(5);
    expect(osirisPilotLabel()).toBe("Pilot · 5 places total");
  });
});
