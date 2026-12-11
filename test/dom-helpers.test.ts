// The URL rule and a datetime question's zone (ADR-0001, Decision 15, and its
// Note of 2026-12-11 on the DOM components), as the default components of
// both bindings read them.

import { describe, expect, it } from "vitest";
import { hostZone, instantFor, offsetText, wallFor } from "../src/hooks/datetime.js";
import { imageSource, linkTarget } from "../src/hooks/urls.js";

describe("the URL rule", () => {
  it("resolves a host-relative URL against the origin of baseUrl, with or without a port", () => {
    expect(imageSource("/logo.svg", "https://library.example:8443/app?x=1")).toBe(
      "https://library.example:8443/logo.svg",
    );
    expect(linkTarget("/rules?branch=central#loans", "https://library.example")).toBe(
      "https://library.example/rules?branch=central#loans",
    );
  });

  // Sabotage: resolving against a base of any scheme turns this red.
  it("resolves a host-relative URL only against an https: baseUrl", () => {
    expect(linkTarget("/rules", "HTTPS://library.example")).toBe("HTTPS://library.example/rules");
    for (const base of [
      "javascript://library.example",
      "http://library.example",
      "data://library.example",
      "ftp://library.example",
      "https://patron@library.example",
      "https://library.example\t",
      "https:library.example",
    ]) {
      expect(imageSource("/logo.svg", base), base).toBeNull();
      expect(linkTarget("/rules", base), base).toBeNull();
    }
  });

  it("refuses what is not a non-empty string, and a scheme in another case is still that scheme", () => {
    expect(imageSource(undefined, "https://library.example")).toBeNull();
    expect(linkTarget(42, "https://library.example")).toBeNull();
    expect(linkTarget("", "https://library.example")).toBeNull();
    expect(linkTarget("HTTPS://library.example/rules", undefined)).toBe(
      "HTTPS://library.example/rules",
    );
    expect(imageSource("DATA:image/png;base64,AA==", undefined)).toBe("DATA:image/png;base64,AA==");
    expect(linkTarget("https:library.example", undefined)).toBeNull();
    expect(linkTarget("/rules\n", "https://library.example")).toBeNull();
    expect(linkTarget("/rules", "/relative-base")).toBeNull();
  });
});

describe("a datetime question's zone", () => {
  const denverish = (wall: string, zone: string) => {
    expect(zone).toBe("America/Denver");
    return wall < "2026-03-08T02:00" || wall >= "2026-11-01T02:00" ? -420 : -360;
  };
  const zone = hostZone("America/Denver", denverish);

  it("is the host's only where both options are passed", () => {
    expect(hostZone(undefined, denverish)).toBeNull();
    expect(hostZone("America/Denver", undefined)).toBeNull();
    expect(zone?.timeZone).toBe("America/Denver");
  });

  it("writes an offset as plus or minus hours and minutes, or Z", () => {
    expect(offsetText(0)).toBe("Z");
    expect(offsetText(330)).toBe("+05:30");
    expect(offsetText(-420)).toBe("-07:00");
    expect(offsetText(-570)).toBe("-09:30");
  });

  it("sends a wall time with the host zone's offset, seconds kept and a fraction dropped", () => {
    expect(instantFor("2026-12-14T09:30", zone)).toBe("2026-12-14T09:30-07:00");
    expect(instantFor("2026-07-14T09:30:15.000", zone)).toBe("2026-07-14T09:30:15-06:00");
  });

  it("sends a wall time unchanged where it is not one, or the zone answers no offset", () => {
    expect(instantFor("tomorrow", zone)).toBe("tomorrow");
    expect(
      instantFor(
        "2026-12-14T09:30",
        hostZone("Nowhere/Else", () => Number.NaN),
      ),
    ).toBe("2026-12-14T09:30");
  });

  it("shows an instant as the wall time it is in the host's zone", () => {
    expect(wallFor("2026-12-14T16:30Z", zone)).toBe("2026-12-14T09:30");
    expect(wallFor("2026-07-14T15:30:20+00:00", zone)).toBe("2026-07-14T09:30:20");
    expect(wallFor("2026-12-14T09:30-07:00", zone)).toBe("2026-12-14T09:30");
    expect(wallFor("2026-12-14T12:00+05:30", zone)).toBe("2026-12-13T23:30");
  });

  it("shows nothing for what is not an instant, a year past four digits or a zone that answers no offset", () => {
    expect(wallFor(17, zone)).toBeNull();
    expect(wallFor("2026-12-14", zone)).toBeNull();
    expect(wallFor("9999-12-31T23:30-12:00", zone)).toBeNull();
    expect(wallFor("1000-01-01T00:30+14:00", null)).toBeNull();
    expect(
      wallFor(
        "2026-12-14T16:30Z",
        hostZone("Nowhere/Else", () => Number.NaN),
      ),
    ).toBeNull();
    let asked = 0;
    const secondFails = hostZone("Nowhere/Else", () => (asked++ === 0 ? -420 : Number.NaN));
    expect(wallFor("2026-12-14T16:30Z", secondFails)).toBeNull();
  });
});
