/**
 * Local stand-in for ListenBrainz and MusicBrainz, so the browser tests
 * don't depend on either being up. Started by `playwright.config.ts`,
 * which points the app at it (`LISTENBRAINZ_API_URL`,
 * `LISTENBRAINZ_LABS_API_URL`, `MUSICBRAINZ_API_URL`). No dependency.
 *
 * It answers with invented listens and a handful of catalog entries, in
 * the shape the real services use. An MBID it doesn't know gets a 404,
 * like the real thing.
 *
 * Controls, for the specs that test an outage:
 *   GET /__mode?set=ok|e500|e429|e401|html|slow|reset[&only=<part of the path>]
 *   GET /__log[?clear=1]   the calls received
 */
import { createHash } from "node:crypto";
import http from "node:http";

const PORT = Number(process.env.STAND_IN_PORT ?? 4010);

/** A stable, well-formed MBID for a name. */
const uuid = (seed) => {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

// ─── Listens ────────────────────────────────────────────────────────

const ARTISTS = [
  "Nils Frahm", "Khruangbin", "Little Simz", "Floating Points", "Rosalía", "Caribou",
  "Bicep", "Alabama Shakes", "Tame Impala", "Kiasmos", "Noname", "Jon Hopkins",
];
const TRACKS = [
  "Says", "Friday Morning", "Gorilla", "Silhouettes", "Saoko", "Home", "Glue",
  "Hold On", "Let It Happen", "Looped", "Rainforest", "Emerald Rush", "Maria También", "Point and Kill",
];
const NOW = Math.floor(Date.now() / 1000);

const listens = Array.from({ length: 900 }, (_, i) => {
  const artist = ARTISTS[(i * 7 + (i % 5)) % ARTISTS.length];
  const track = TRACKS[(i * 3 + (i % 4)) % TRACKS.length];
  const msid = uuid(`msid-${i}`);
  return {
    listened_at: NOW - 600 - i * 5400 - ((i * 37) % 900),
    recording_msid: msid,
    track_metadata: {
      track_name: track,
      artist_name: artist,
      release_name: `${artist} LP`,
      additional_info: { duration_ms: 180_000 + ((i * 13) % 90) * 1000, recording_msid: msid },
      mbid_mapping: {
        recording_mbid: uuid(`rec-${artist}-${track}`),
        release_mbid: uuid(`rel-${artist}`),
        artist_mbids: [uuid(`artist-${artist}`)],
      },
    },
  };
});
const mbidOf = (listen) => listen.track_metadata.mbid_mapping?.recording_mbid;
const loved = [...new Map(listens.slice(0, 40).filter((_, i) => i % 3 === 0).map((l) => [mbidOf(l), l])).values()];

// Newest loves ListenBrainz never linked to MusicBrainz: no MBID, and a
// name only when asked (`metadata=true`), or none at all for the last one.
const unlinked = new Set(loved.slice(1, 5));
const nameless = loved[4];

/** Distinct keys of the listens, most played first: `[key, listens]`. */
function ranking(keyOf) {
  const counts = new Map();
  for (const l of listens) counts.set(keyOf(l), (counts.get(keyOf(l)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}

// ─── Catalog ────────────────────────────────────────────────────────
// The MBIDs of `STABLE_MBIDS` (tests/e2e/_helpers.ts) are the real ones,
// so the same specs also run against a live instance.

const BEATLES = { id: "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d", name: "The Beatles" };
const PLEASE = { id: "de208292-8db5-3aed-a14a-b37a84d8c521", title: "Please Please Me" };
const PLEASE_CD = "10ba4ca0-79aa-4e44-a315-2f663c8084bd";
const HEY_JUDE = { id: "da972cd2-7eb1-4b3c-8474-4562f7ba0c07", title: "Hey Jude" };

const artistNames = new Map([
  [BEATLES.id, BEATLES.name],
  ...ARTISTS.map((name) => [uuid(`artist-${name}`), name]),
]);
const credit = (a) => [{ name: a.name, joinphrase: "", artist: { ...a, "sort-name": a.name } }];
const TAGS = [{ name: "rock", count: 12 }, { name: "pop", count: 7 }];
const pleaseGroup = {
  ...PLEASE,
  "primary-type": "Album",
  "secondary-types": [],
  "first-release-date": "1963-03-22",
  disambiguation: "",
};
const pleaseStub = { id: PLEASE_CD, title: PLEASE.title, status: "Official", date: "1987-02-26", country: "US" };
const paul = { id: uuid("artist-Paul McCartney"), name: "Paul McCartney", "sort-name": "McCartney, Paul" };

function artist(id) {
  const name = artistNames.get(id);
  if (!name) return null;
  const beatles = id === BEATLES.id;
  return {
    id,
    name,
    "sort-name": beatles ? "Beatles, The" : name,
    type: "Group",
    country: "GB",
    area: { id: uuid("area-gb"), name: "United Kingdom", "iso-3166-1-codes": ["GB"] },
    "life-span": beatles ? { begin: "1957-03", end: "1970-04-10", ended: true } : { begin: "2008", ended: false },
    disambiguation: "",
    tags: TAGS,
    genres: TAGS,
    aliases: [],
    rating: { value: 4.5, "votes-count": 10 },
    relations: beatles
      ? [
          { type: "member of band", direction: "backward", begin: "1957", end: "1970", ended: true, attributes: ["bass guitar"], artist: paul },
          { type: "official homepage", url: { id: uuid("url"), resource: "https://www.thebeatles.com/" } },
        ]
      : [],
  };
}

const TRACKLIST = ["I Saw Her Standing There", "Misery", "Please Please Me", "Love Me Do", "Twist and Shout"];
const release = {
  ...pleaseStub,
  "release-group": pleaseGroup,
  "artist-credit": credit(BEATLES),
  "label-info": [{ "catalog-number": "CDP 7 46435 2", label: { id: uuid("label"), name: "Parlophone" } }],
  relations: [],
  media: [
    {
      format: "CD",
      position: 1,
      "track-count": TRACKLIST.length,
      tracks: TRACKLIST.map((title, i) => ({
        id: uuid(`track-${title}`),
        number: String(i + 1),
        position: i + 1,
        title,
        length: 150_000 + i * 1000,
        recording: { id: uuid(`rec-${title}`), title, length: 150_000 + i * 1000 },
      })),
    },
  ],
};

// Older than every listen above: the album heard start to finish three
// times, and "Hey Jude" always followed by "Misery". They give the album
// and track pages an owner's side.
const beatlesListen = (at, title, id, album, albumMbid) => {
  const msid = uuid(`msid-beatles-${at}`);
  return {
    listened_at: at,
    recording_msid: msid,
    track_metadata: {
      track_name: title,
      artist_name: BEATLES.name,
      release_name: album,
      additional_info: { duration_ms: 150_000, recording_msid: msid },
      mbid_mapping: { recording_mbid: id, release_mbid: albumMbid, artist_mbids: [BEATLES.id] },
    },
  };
};
for (const daysAgo of [80, 200, 460]) {
  const start = NOW - daysAgo * 86_400;
  TRACKLIST.forEach((title, i) =>
    listens.push(beatlesListen(start + i * 180, title, uuid(`rec-${title}`), PLEASE.title, PLEASE_CD)),
  );
  listens.push(
    beatlesListen(start + 7200, HEY_JUDE.title, HEY_JUDE.id, "Hey Jude", uuid("rel-Hey Jude")),
    beatlesListen(start + 7650, "Misery", uuid("rec-Misery"), PLEASE.title, PLEASE_CD),
  );
}
listens.sort((x, y) => y.listened_at - x.listened_at);

const recording = {
  ...HEY_JUDE,
  length: 425_000,
  disambiguation: "",
  "first-release-date": "1968-08-26",
  isrcs: [],
  "artist-credit": credit(BEATLES),
  releases: [{ ...pleaseStub, "release-group": pleaseGroup, "artist-credit": credit(BEATLES) }],
  relations: [],
  tags: TAGS,
  genres: TAGS,
  rating: { value: 4.8, "votes-count": 20 },
};

/** The body of a MusicBrainz answer, or null for a 404. */
function musicbrainz(path, q) {
  const [, entity, id] = path.split("/");
  if (id) {
    if (entity === "artist") return artist(id);
    if (entity === "release-group" && id === PLEASE.id) {
      return { ...pleaseGroup, "artist-credit": credit(BEATLES), releases: [pleaseStub], tags: TAGS, genres: TAGS, relations: [] };
    }
    if (entity === "release" && id === PLEASE_CD) return release;
    if (entity === "recording" && id === HEY_JUDE.id) return recording;
    return null;
  }
  // Browse (`?artist=`) and search (`?query=`).
  const about = q.get("artist") === BEATLES.id || /beatles|please|jude/i.test(q.get("query") ?? "");
  switch (entity) {
    case "artist":
      return { count: about ? 1 : 0, artists: about ? [{ ...artist(BEATLES.id), score: 100 }] : [] };
    case "release-group":
      return {
        "release-group-count": about ? 1 : 0,
        "release-groups": about ? [{ ...pleaseGroup, "artist-credit": credit(BEATLES), score: 100 }] : [],
      };
    case "recording":
      return { recordings: about ? [{ ...recording, score: 100 }] : [] };
    case "event":
      return { events: [] };
    default:
      return null;
  }
}

// ─── ListenBrainz ───────────────────────────────────────────────────

const NOT_FOUND = { status: 404, body: { code: 404, error: "Not found" } };
const NOT_COMPUTED = { status: 204 };
const ok = (body) => ({ status: 200, body });

function userStats(user, kind, q) {
  const n = Number(q.get("count") ?? 25);
  const base = {
    user_id: user,
    range: q.get("range") ?? "all_time",
    last_updated: NOW - 3 * 3600,
    from_ts: NOW - 86_400 * 60,
    to_ts: NOW,
  };
  const artists = ranking((l) => l.track_metadata.artist_name);
  switch (kind) {
    case "artists":
      return ok({
        payload: {
          ...base,
          total_artist_count: artists.length,
          count: Math.min(n, artists.length),
          artists: artists.slice(0, n).map(([name, count]) => ({
            artist_name: name,
            artist_mbid: uuid(`artist-${name}`),
            listen_count: count,
          })),
        },
      });
    case "recordings": {
      const rows = ranking((l) => `${l.track_metadata.artist_name}\u0000${l.track_metadata.track_name}`);
      return ok({
        payload: {
          ...base,
          total_recording_count: rows.length,
          count: Math.min(n, rows.length),
          recordings: rows.slice(0, n).map(([key, count]) => {
            const [name, track] = key.split("\u0000");
            return {
              track_name: track,
              artist_name: name,
              release_name: `${name} LP`,
              recording_mbid: uuid(`rec-${name}-${track}`),
              release_mbid: uuid(`rel-${name}`),
              artist_mbids: [uuid(`artist-${name}`)],
              listen_count: count,
            };
          }),
        },
      });
    }
    case "release-groups":
      return ok({
        payload: {
          ...base,
          total_release_group_count: artists.length,
          count: Math.min(n, artists.length),
          release_groups: artists.slice(0, n).map(([name, count]) => ({
            release_group_name: `${name} LP`,
            release_group_mbid: uuid(`rg-${name}`),
            artist_name: name,
            artist_mbids: [uuid(`artist-${name}`)],
            listen_count: count,
          })),
        },
      });
    case "artist-map":
      return ok({
        payload: {
          ...base,
          artist_map: [["FRA", 3, 120], ["GBR", 4, 300], ["USA", 5, 480]].map(
            ([country, artist_count, listen_count]) => ({ country, artist_count, listen_count, artists: [] }),
          ),
        },
      });
    case "genre-activity":
      return ok({
        result: ["electronic", "hip hop", "psychedelic rock", "soul", "ambient"].flatMap((genre, g) =>
          Array.from({ length: 24 }, (_, hour) => ({ genre, hour, listen_count: (g * 7 + hour * 3) % 23 })),
        ),
      });
    default:
      return NOT_COMPUTED;
  }
}

function listenbrainz(method, path, q, body) {
  const [, area, a, b, c] = path.split("/");
  if (method === "POST") {
    const input = JSON.parse(body || "null");
    switch (path) {
      case "/similar-artists/json":
        return ok(
          ARTISTS.slice(0, 5).map((name, i) => ({ artist_mbid: uuid(`artist-${name}`), name, score: 100 - i })),
        );
      case "/popularity/recording":
        return ok(
          input.recording_mbids.map((id) => ({ recording_mbid: id, total_listen_count: 5000, total_user_count: 900 })),
        );
      case "/feedback/recording-feedback": {
        const same = (l) =>
          input.recording_msid ? l.recording_msid === input.recording_msid : mbidOf(l) === input.recording_mbid;
        const at = loved.findIndex(same);
        if (at >= 0) loved.splice(at, 1);
        const listen = listens.find(same);
        if (input.score === 1 && listen) loved.unshift(listen);
        return ok({ status: "ok" });
      }
      case "/delete-listen": {
        const at = listens.findIndex(
          (l) => l.listened_at === input.listened_at && l.recording_msid === input.recording_msid,
        );
        if (at >= 0) listens.splice(at, 1);
        return ok({ status: "ok" });
      }
      case "/submit-listens":
        for (const l of input.payload) listens.push({ ...l, recording_msid: uuid(JSON.stringify(l)) });
        listens.sort((x, y) => y.listened_at - x.listened_at);
        return ok({ status: "ok" });
      default:
        return NOT_FOUND;
    }
  }
  if (area === "user" && b === "listens") {
    const max = Number(q.get("max_ts") ?? Infinity);
    const min = Number(q.get("min_ts") ?? -Infinity);
    const rows = listens
      .filter((l) => l.listened_at < max && l.listened_at > min)
      .slice(0, Math.min(Number(q.get("count") ?? 25), 1000))
      .map((l) => ({ ...l, user_name: a }));
    return ok({ payload: { count: rows.length, user_id: a, listens: rows } });
  }
  if (area === "user" && b === "listen-count") return ok({ payload: { count: listens.length } });
  if (area === "user" && b === "playing-now") {
    return ok({ payload: { count: 0, user_id: a, playing_now: true, listens: [] } });
  }
  if (area === "stats" && a === "user") return userStats(b, c, q);
  if (area === "stats" && c === "listeners") {
    const totals = { total_listen_count: 1_000_000, total_user_count: 20_000, listeners: [] };
    return ok({ payload: a === "artist" ? { artist_mbid: b, ...totals } : { release_group_mbid: b, ...totals } });
  }
  if (area === "popularity" && a === "top-recordings-for-artist") {
    const name = artistNames.get(b);
    if (!name) return ok([]);
    const titles = b === BEATLES.id ? [HEY_JUDE.title, ...TRACKLIST] : TRACKS.slice(0, 5);
    return ok(
      titles.map((title, i) => ({
        recording_mbid: title === HEY_JUDE.title ? HEY_JUDE.id : uuid(`rec-${title}`),
        recording_name: title,
        artist_name: name,
        artist_mbids: [b],
        release_name: PLEASE.title,
        release_mbid: PLEASE_CD,
        total_listen_count: 9000 - i * 500,
        total_user_count: 1200 - i * 50,
      })),
    );
  }
  if (path === "/metadata/recording/") {
    const out = {};
    for (const id of (q.get("recording_mbids") ?? "").split(",")) {
      const m = listens.find((l) => mbidOf(l) === id)?.track_metadata;
      if (!m) continue;
      out[id] = {
        artist: { name: m.artist_name, artists: [{ artist_mbid: m.mbid_mapping.artist_mbids[0], name: m.artist_name, join_phrase: "" }] },
        recording: { name: m.track_name, length: m.additional_info?.duration_ms },
        release: { name: m.release_name, mbid: m.mbid_mapping.release_mbid, release_group_mbid: uuid(`rg-${m.artist_name}`) },
      };
    }
    return ok(out);
  }
  if (area === "feedback" && c === "get-feedback") {
    const offset = Number(q.get("offset") ?? 0);
    const rows = loved.slice(offset, offset + Number(q.get("count") ?? 25)).map((l) => ({
      created: l.listened_at + 60,
      recording_mbid: unlinked.has(l) ? null : mbidOf(l),
      recording_msid: l.recording_msid,
      score: 1,
      user_id: b,
      track_metadata:
        q.get("metadata") === "true" && l !== nameless
          ? { track_name: l.track_metadata.track_name, artist_name: l.track_metadata.artist_name, release_name: null }
          : null,
    }));
    return ok({ count: rows.length, total_count: loved.length, offset, feedback: rows });
  }
  if (path === "/validate-token") {
    return ok({ code: 200, message: "Token valid.", valid: true, user_name: process.env.OWNER_USERNAME ?? "testowner" });
  }
  return NOT_FOUND;
}

// ─── Server ─────────────────────────────────────────────────────────

let mode = { set: "ok", only: null };
let log = [];

function json(res, status, body, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(status === 204 ? undefined : JSON.stringify(body));
}

function answer(req, res, url, body) {
  const { pathname, searchParams } = url;
  if (pathname.startsWith("/ws/2/")) {
    const found = musicbrainz(pathname.slice("/ws/2".length), searchParams);
    return found ? json(res, 200, found) : json(res, 404, { error: "Not Found" });
  }
  const path = pathname.replace(/^\/(1|labs)(?=\/)/, "");
  const result = listenbrainz(req.method, path, searchParams, body);
  return json(res, result.status, result.body, { "X-RateLimit-Remaining": "29", "X-RateLimit-Reset-In": "8" });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
  if (url.pathname === "/__mode") {
    mode = { set: url.searchParams.get("set") ?? "ok", only: url.searchParams.get("only") };
    return json(res, 200, mode);
  }
  if (url.pathname === "/__log") {
    json(res, 200, log);
    if (url.searchParams.has("clear")) log = [];
    return;
  }
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const active = !mode.only || req.url.includes(mode.only) ? mode.set : "ok";
    log.push({ method: req.method, path: req.url, body, mode: active });
    if (log.length > 2000) log.shift();
    switch (active) {
      case "e500":
        return json(res, 500, { code: 500, error: "Internal Server Error" });
      case "e429":
        return json(res, 429, { code: 429, error: "Too Many Requests" }, { "X-RateLimit-Remaining": "0", "X-RateLimit-Reset-In": "6" });
      case "e401":
        return json(res, 401, { code: 401, error: "Invalid authorization token." });
      case "html":
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end("<!DOCTYPE html><title>ListenBrainz</title><h1>Down for maintenance</h1>");
      case "reset":
        return req.socket.destroy();
      case "slow":
        return void setTimeout(() => answer(req, res, url, body), 15_000);
      default:
        return answer(req, res, url, body);
    }
  });
});
server.listen(PORT, "127.0.0.1", () => console.log(`stand-in for ListenBrainz and MusicBrainz on ${PORT}`));
