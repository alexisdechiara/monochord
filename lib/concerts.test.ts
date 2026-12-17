import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildArtistIndex,
  distanceKm,
  mergeConcerts,
  parseMusicBrainzEvents,
  parseTicketmasterEvents,
  roundCoord,
  type Concert,
} from "./concerts.ts";

const PARIS = { lat: 48.9, lon: 2.3 };
const index = buildArtistIndex([
  { mbid: "a1", name: "Ysé" },
  { mbid: "a2", name: "The Band" },
]);

test("roundCoord and distanceKm", () => {
  assert.equal(roundCoord(48.8566), 48.9);
  assert.equal(roundCoord(-0.04), -0);
  const lyon = { lat: 45.76, lon: 4.84 };
  assert.ok(Math.abs(distanceKm(PARIS, lyon) - 400) < 15);
});

test("parseTicketmasterEvents matches by MBID link, then by folded name", () => {
  const json = {
    _embedded: {
      events: [
        {
          id: "e1",
          name: "Tour",
          url: "https://www.ticketmaster.fr/e1",
          dates: { start: { localDate: "2027-03-01", localTime: "20:00:00" } },
          _embedded: {
            venues: [{ name: "Zénith", city: { name: "Paris" }, location: { latitude: "48.89", longitude: "2.39" } }],
            attractions: [{ name: "Someone Else", externalLinks: { musicbrainz: [{ id: "a2" }] } }],
          },
        },
        {
          id: "e2",
          name: "YSE live",
          dates: { start: { localDate: "2027-04-01" } },
          _embedded: { attractions: [{ name: "  yse " }] },
        },
        { id: "e3", dates: { start: { localDate: "2027-04-02" } }, _embedded: { attractions: [{ name: "Nobody" }] } },
        { id: "e4", dates: { start: { localDate: "bad" } } },
      ],
    },
  };
  const out = parseTicketmasterEvents(json, index, PARIS);
  assert.deepEqual(out.map((c) => [c.id, c.artist.mbid, c.time, c.city]), [
    ["tm:e1", "a2", "20:00", "Paris"],
    ["tm:e2", "a1", null, null],
  ]);
  assert.equal(out[0].artist.name, "The Band");
  assert.ok(out[0].distanceKm !== null && out[0].distanceKm < 10);
  assert.equal(out[1].url, null);
  assert.deepEqual(parseTicketmasterEvents({}, index, PARIS), []);
});

test("parseMusicBrainzEvents keeps future concerts within the radius", () => {
  const ev = (id: string, date: string, lat: number, extra = {}) => ({
    id,
    name: "",
    type: "Concert",
    "life-span": { begin: date },
    relations: [{ place: { name: "Hall", coordinates: { latitude: lat, longitude: 2.3 }, area: { name: "Town" } } }],
    ...extra,
  });
  const out = parseMusicBrainzEvents(
    {
      events: [
        ev("future", "2027-01-10", 48.95),
        ev("past", "2026-01-10", 48.95),
        ev("far", "2027-01-10", 40),
        ev("cancelled", "2027-01-10", 48.95, { cancelled: true }),
        ev("award", "2027-01-10", 48.95, { type: "Award ceremony" }),
      ],
    },
    { mbid: "a1", name: "Ysé" },
    PARIS,
    100,
    "2026-12-17",
  );
  assert.deepEqual(out.map((c) => c.id), ["mb:future"]);
  assert.equal(out[0].title, "Ysé");
  assert.equal(out[0].city, "Town");
});

test("mergeConcerts dedupes per artist and day, Ticketmaster first", () => {
  const c = (id: string, source: Concert["source"], date: string, mbid = "a1"): Concert => ({
    id, source, date, artist: { mbid, name: mbid }, title: "", time: null, venue: null, city: null, distanceKm: null, url: null,
  });
  const out = mergeConcerts(
    [[c("mb:1", "musicbrainz", "2027-01-02")], [c("tm:1", "ticketmaster", "2027-01-02"), c("tm:2", "ticketmaster", "2027-01-01", "a2"), c("tm:old", "ticketmaster", "2020-01-01")]],
    "2026-12-17",
  );
  assert.deepEqual(out.map((x) => x.id), ["tm:2", "tm:1"]);
});
