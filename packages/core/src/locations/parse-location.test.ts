import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isUsOrRemote, parseLocation, parseWithOffices, type Place } from "./parse-location.ts";

const placeName = (p: Place) => p.region ?? [p.city, p.state ?? p.country].filter(Boolean).join(", ");

function read(text: string | null, offices: string[] = []): string {
  const { places, workMode } = parseWithOffices(text, offices);
  return `${places.map(placeName).join(" | ")} [${workMode ?? ""}]`.trim();
}

describe("the location parser", () => {
  it.each([
    // Lists.
    ["Austin, TX; Reno, NV", "Austin, TX | Reno, NV []"],
    ["Austin, TX / Reno, NV", "Austin, TX | Reno, NV []"],
    ["Charlotte, NC or Frisco, TX", "Charlotte, NC | Frisco, TX []"],
    ["San Francisco, CA, New York, NY", "San Francisco, CA | New York, NY []"],
    ["New York OR Chicago", "NY | Chicago, IL []"],
    // States, however they're written.
    ["Remote - TX", "TX [remote]"],
    ["Texas", "TX []"],
    ["Washington, D.C.", "Washington, DC []"],
    ["CA - San Francisco", "San Francisco, CA []"],
    // Names that mean more than one thing.
    ["Ontario, CA", "Ontario, CA []"],
    ["Toronto, Ontario", "Toronto, CA []"],
    ["Toronto, ON, CA", "Toronto, CA []"],
    ["Bangalore, IN", "Bengaluru, IN []"],
    ["Indianapolis, IN", "Indianapolis, IN []"],
    ["Berlin, DE", "Berlin, DE []"],
    ["Wilmington, DE", "Wilmington, DE []"],
    ["Perth, WA, Australia", "Perth, AU []"],
    ["Paris", "Paris, FR []"],
    ["Paris, TX", "Paris, TX []"],
    ["London, KY", "London, KY []"],
    ["Princeton; New Jersey", "Princeton, NJ | NJ []"],
    ["Georgia", "GA []"],
    ["Tbilisi, Georgia", "Tbilisi, GE []"],
    ["Georgia - Batumi", "Batumi, GE []"],
    ["Tbilisi, Georgia; Savannah, Georgia", "Tbilisi, GE | Savannah, GA []"],
    ["New Mexico", "NM []"],
    // US towns with a country's or a province's name.
    ["Holland, MI", "Holland, MI []"],
    ["Lebanon, NH", "Lebanon, NH []"],
    ["Lebanon, PA 17042, US", "Lebanon, PA []"],
    ["Jamaica, NY", "Jamaica, NY []"],
    ["Brazil, IN", "Brazil, IN []"],
    ["Lebanon, IN", "Lebanon, IN []"],
    ["Lebanon, OR", "Lebanon, OR []"],
    ["Victoria, MN", "Victoria, MN []"],
    ["Hybrid - Mexico, MO", "Mexico, MO [hybrid]"],
    ["Beirut, Lebanon; Lebanon, TN", "Beirut, LB | Lebanon, TN []"],
    ["Mexico; New York, NY", "MX | New York, NY []"],
    // Another country's own state codes.
    ["Chennai, India, TN", "Chennai, IN []"],
    ["Brazil, SC", "BR []"],
    // Cities too small for the list.
    ["Starbase, TX", "Starbase, TX []"],
    ["Llanbedr, Wales", "Llanbedr, GB []"],
    // Areas, and words that aren't places.
    ["SF Bay Area", "CA []"],
    ["Atlanta Warehouse", "Atlanta, GA []"],
    ["Northeast - United States", "US []"],
    ["Multiple Locations", "[]"],
    // Work modes.
    ["Denver, CO - Hybrid", "Denver, CO [hybrid]"],
    ["Distributed", "[remote]"],
    ["Remote", "[remote]"],
    ["Virginia - Onsite", "VA [on_site]"],
    ["Seattle, WA or Remote", "Seattle, WA []"],
    ["SF, NYC, Remote", "San Francisco, CA | New York, NY []"],
    ["Remote - Seattle; Denver, CO - Hybrid", "Seattle, WA | Denver, CO []"],
  ])("reads %j as %j", (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it.each([
    ["Hybrid", ["Austin, Texas, United States"], "Austin, TX [hybrid]"],
    ["Remote", ["Remote - Germany"], "DE [remote]"],
    [null, ["London"], "London, GB []"],
    // The text names a place, so the offices don't matter.
    ["Denver, CO", ["London"], "Denver, CO []"],
    ["Flexible", [], "[]"],
  ])("reads %j filed under %j as %j", (text, offices, expected) => {
    expect(read(text, offices)).toBe(expected);
  });
});

describe("the US-or-remote rule", () => {
  it.each([
    ["Austin, TX", true],
    ["Remote - US", true],
    ["Remote, North America", true],
    ["Remote - Americas", true],
    ["Worldwide", true],
    ["Remote", true],
    ["London; New York, NY", true],
    ["Holland, MI", true],
    ["Lebanon, NH", true],
    ["Jamaica, NY", true],
    ["", true],
    ["Multiple Locations", true],
    ["London", false],
    ["Toronto, CA", false],
    ["Tbilisi, Georgia", false],
    ["Remote - Canada", false],
    ["Beirut, Lebanon", false],
    ["Remote - Jamaica", false],
    ["Australia, WA", false],
    ["Remote (EMEA)", false],
    ["Remote, LATAM", false],
  ])("%j is kept: %j", (text, kept) => {
    expect(isUsOrRemote(parseLocation(text))).toBe(kept);
  });
});

// A few hundred saved real texts. Over 5% unreadable is the point where #14 says to consider AI.
describe("saved real location texts", () => {
  const lines = readFileSync(new URL("./fixtures/location-texts.txt", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"));
  const cases = lines.map((line) => line.split(" => ") as [string, string]);

  it.each(cases)("reads %j as %j", (text, expected) => {
    expect(read(text)).toBe(expected);
  });

  it("is unreadable for under 5% of them", () => {
    const unreadable = cases.filter(([text]) => read(text) === "[]");
    console.log(`Unreadable location texts: ${unreadable.length} of ${cases.length}`);
    expect(cases.length).toBeGreaterThan(300);
    expect(unreadable.length / cases.length).toBeLessThan(0.05);
  });
});
