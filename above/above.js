"use strict";
// Above Swallow Arbor: the bot's Bluesky posts (@above.swallowarbor.com) read straight from Bluesky's public API in
// the browser, no server of our own. The newest post's screenshot leads, the rest are a list; a click opens the
// screenshot. Every 30 s the feed is checked again, and a post that is new since the last check flies its aircraft's
// silhouette across the banner (shapes.js, tar1090's shapes; aircraft-types.js names the type).
//
// Photos of the airframe come from planespotters.net's public API, looked up from the browser by the registration or
// address the bot puts in the screenshot's alt text (older posts: the flight, when it is a registration), the way
// tar1090 does it. Their terms: the thumbnail as served, the photographer named, a link back. Lookups are cached in
// localStorage, run two at a time, and only for rows that have scrolled into view.
//
// A row's picture is the planespotters photo when there is one, else the airline's logo (FlightAware's, by the
// three-letter airline code that starts an airline callsign), else the post's screenshot. The newest sighting and
// the lightbox carry the logo as a badge by the flight number.
//
// The bot posts to Threads too, and the interesting sightings to X, and writes a small public record per posted
// sighting into its Bluesky repository (AboveTustin's [bluesky] manifest: the sighting's id and the URL of each post it
// became). The page lists those records (com.atproto.repo.listRecords, no key, CORS open) beside the feed and offers
// each sighting's post on every network it reached.

const ACTOR = "above.swallowarbor.com";
const API = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed";
const RECORDS = "https://bsky.social/xrpc/com.atproto.repo.listRecords";   // the PDS entryway lists any collection of the account
const MANIFEST = "io.github.kevinabrandon.abovetustin.sighting";
const NETWORK_NAMES = { bluesky: "Bluesky", threads: "Threads", x: "X" };
const TZ = "America/Los_Angeles";
const POLL_MS = 30000;
const demo = new URLSearchParams(location.search);   // ?flyover=&type= tries the animation
const FLY_WITHIN_MS = 120000;
const CONSTANT_TAGS = new Set(["#AboveSwallowArbor", "#AboveTustin", "#ADSB", "#planespotting", "#avgeek", "#CentralCoast"]);
const COMPASS = { N: 0, NNE: 22.5, NE: 45, ENE: 67.5, E: 90, ESE: 112.5, SE: 135, SSE: 157.5, S: 180, SSW: 202.5, SW: 225, WSW: 247.5, W: 270, WNW: 292.5, NW: 315, NNW: 337.5 };

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
const fmtTime = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const fmtDay = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" });
const fmtKey = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
function shortTime(d) { return fmtTime.format(d).replace(":00", "").replace(" ", "").toLowerCase(); }
function ago(d) {
  const s = (Date.now() - d) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
const nth = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
function when(d) { return fmtKey.format(d) === fmtKey.format(new Date()) ? shortTime(d) : `${fmtDay.format(d)}, ${shortTime(d)}`; }
const place = (code) => AIRPORTS[code] || code;
// "San Luis Obispo, CA to Santa Barbara, CA"; with one end unknown, "from San Luis Obispo, CA" or "to Santa Barbara, CA"
function routeWords(legs) {
  const known = legs.filter((l) => l !== "?");
  if (!known.length) return "";
  if (known.length === legs.length) return legs.map(place).join(" to ");
  return (legs[legs.length - 1] === "?" ? "from " : "to ") + known.map(place).join(" to ");
}

// ---- one post, taken apart ----------------------------------------------------------------------------------
// "#QXE2249 SAN-SBP, Embraer ERJ-170-200 (long wing) (Horizon Air, 2017) : 0.5 mi away @ 3575 ft and 53.0° frm hrzn,
//  heading N @ 243mi/h 23:25:09. 7th sighting. #AfterHours #WelcomeHome #AboveSwallowArbor ..." (older posts lack the
//  type part; the sighting count, from the second visit on, since 2026-12-10)
// a US registration, or a hyphenated one (C-GABC, G-ABCD, VH-ABC): a flight that is one names the airframe itself
const REGISTRATION = /^(N[1-9]\d{0,4}[A-Z]{0,2}|[A-Z0-9]{1,2}-[A-Z0-9]{2,5})$/;
const FACTS = /([\d.]+) mi away @ (\d+) ft and ([\d.]+)° frm hrzn, heading ([NSEW]{1,3}) @ (\d+)\s*mi\/h (\d\d:\d\d:\d\d)/;
function parsePost(item) {
  const post = item.post, r = post.record || {}, text = r.text || "";
  const allTags = [...text.matchAll(/#[A-Za-z0-9_]+/g)].map((m) => m[0]);
  const tags = allTags.slice(1).filter((t) => !CONSTANT_TAGS.has(t));
  const body = text.replace(/(\s*#[A-Za-z0-9_]+)+\s*$/, "").trim();
  const head = body.match(/^#(\S+)(?: ((?:[A-Z0-9]{3,4}|\?)(?:-(?:[A-Z0-9]{3,4}|\?))+))?(?:, (.*?) \(([^()]*)\))? : /)
            || body.match(/^(Unidentified aircraft)()()() /);
  const facts = body.match(FACTS) || [];
  const seenM = body.match(/\b(\d+)(?:st|nd|rd|th) sighting\b/);
  const seen = seenM ? Number(seenM[1]) : allTags.includes("#FirstSighting") ? 1 : 0;   // 0: the post doesn't say
  let operator = "", year = "";
  if (head && head[4]) {
    const oy = head[4].match(/^(.*?)(?:, (\d{4}))?$/);
    operator = oy[1] === "?" ? "" : oy[1]; year = oy[2] || "";
  }
  const desc = head && head[3] && head[3] !== "?" ? head[3] : "";
  const img = (post.embed && post.embed.images && post.embed.images[0]) || null;
  const legs = head && head[2] ? head[2].split("-") : [];   // a leg may be "?": the bot didn't know that end of the route
  const alt = img ? img.alt || "" : "";
  const flight = head ? head[1] : body.split(" ")[0].replace(/^#/, "");
  const regM = alt.match(/registration ([A-Z0-9-]+)/), hexM = alt.match(/\bhex ([0-9A-F]{6})\b/);
  const reg = regM ? regM[1] : REGISTRATION.test(flight) ? flight : "";
  return {
    uri: post.uri, link: `https://bsky.app/profile/${ACTOR}/post/${post.uri.split("/").pop()}`,
    at: new Date(r.createdAt || post.indexedAt), text,
    flight, reg, hex: hexM ? hexM[1] : "",
    route: legs, routeWords: routeWords(legs),
    desc, operator, year, tags, seen,
    dist: facts[1] || "", alt: facts[2] || "", el: facts[3] || "", heading: facts[4] || "", speed: facts[5] || "",
    thumb: img ? img.thumb : "", full: img ? img.fullsize : "", alt_text: img ? img.alt || "" : "",
    ratio: img && img.aspectRatio ? img.aspectRatio.width / img.aspectRatio.height : 1,
  };
}

// ---- the silhouette: the type designator when the post names one, else the type's long name in tar1090's table ----
const TYPE_NAMES = {};
for (const [code, [name]] of Object.entries(AIRCRAFT_TYPES)) if (name && !(name.toUpperCase() in TYPE_NAMES)) TYPE_NAMES[name.toUpperCase()] = code;   // BALL, DRON, GND have no name: a post without a type is not a balloon
function markerFor(p) {
  const d = (p.desc || "").trim();
  if (p.flight === "DEMO" && shapes[d.toLowerCase()]) return [d.toLowerCase(), 1];   // the demo may name a shape outright: glider, chinook
  let code = /^[A-Z0-9]{2,4}$/.test(d) && AIRCRAFT_TYPES[d] ? d : TYPE_NAMES[d.toUpperCase()] || "";
  if (code) { const t = AIRCRAFT_TYPES[code]; return planeMarker("", code, t[1], t[2]); }
  const s = d.toLowerCase();
  if (/helicopter|ec-1|bell 2|bell 4|sikorsky|robinson|airbus helicopters|agusta|eurocopter/.test(s)) return ["helicopter", 1];
  if (/747|a-?380|777|787|a-?330|a-?350|dc-10|md-11|767/.test(s)) return ["heavy_2e", 0.96];
  if (/c-?130|hercules/.test(s)) return ["c130", 1];           // the bot's "Lockheed Martin C-130J-30 Hercules" is not tar1090's name
  if (/citation|gulfstream|challenger|global|learjet|falcon|phenom|hawker|legacy|praetor/.test(s)) return ["jet_swept", 0.96];
  if (/king air|caravan|pc-12|metro|twin|baron|pilatus|tbm|kodiak/.test(s)) return ["twin_large", 0.96];
  if (/cessna|cirrus|piper|bonanza|diamond|mooney|beech|grumman|american aa|rv-|skyhawk/.test(s)) return ["cessna", 1];
  if (!d && /^[A-Z]{3}\d/.test(p.flight)) return ["airliner", 0.96];
  return d ? ["airliner", 0.96] : ["cessna", 1];
}
// the type description (L2J and the like) for the post's aircraft, when tar1090's table knows the type
function typeDescFor(p) {
  const d = (p.desc || "").trim();
  const code = /^[A-Z0-9]{2,4}$/.test(d) && AIRCRAFT_TYPES[d] ? d : TYPE_NAMES[d.toUpperCase()] || "";
  return code ? AIRCRAFT_TYPES[code][1] : "";
}
function silhouette(p, height, fill, stroke, strokeWidth) {
  const [name, scale] = markerFor(p);
  return shapeSVG(name, height * scale, fill, stroke, strokeWidth);
}

// ---- planespotters.net photos ----------------------------------------------------------------------------------
const PHOTO_API = "https://api.planespotters.net/pub/photos";
const PHOTO_TTL = { hit: 7 * 86400e3, miss: 86400e3 };
const photoCache = new Map();                 // key -> photo record or null; mirrors localStorage "ps:" entries
const photoWaiting = new Map();               // key -> callbacks waiting on a lookup in flight
const photoQueue = []; let photoBusy = 0;
function photoKey(p) { return p.hex ? `hex/${p.hex.toLowerCase()}` : p.reg ? `reg/${p.reg}` : ""; }
function photoStored(key) {
  if (photoCache.has(key)) return photoCache.get(key);
  try {
    const raw = localStorage.getItem("ps:" + key); if (!raw) return undefined;
    const rec = JSON.parse(raw);
    if (Date.now() - rec.at > (rec.photo ? PHOTO_TTL.hit : PHOTO_TTL.miss)) { localStorage.removeItem("ps:" + key); return undefined; }
    photoCache.set(key, rec.photo); return rec.photo;
  } catch (e) { return undefined; }
}
function photoKeep(key, photo) {
  photoCache.set(key, photo);
  try { localStorage.setItem("ps:" + key, JSON.stringify({ at: Date.now(), photo })); } catch (e) { /* storage full or off */ }
}
async function photoLookup(key) {
  const r = await fetch(`${PHOTO_API}/${key}`);
  if (!r.ok) throw new Error(`planespotters answered ${r.status}`);
  const j = await r.json(); const ph = (j.photos || [])[0];
  if (!ph) return null;
  return { thumb: ph.thumbnail.src, large: (ph.thumbnail_large || ph.thumbnail).src, w: (ph.thumbnail_large || ph.thumbnail).size.width,
           h: (ph.thumbnail_large || ph.thumbnail).size.height, link: ph.link, by: ph.photographer };
}
function photoPump() {
  while (photoBusy < 2 && photoQueue.length) {
    const key = photoQueue.shift(); photoBusy++;
    photoLookup(key).then((photo) => photoKeep(key, photo), () => photoCache.set(key, null))
      .finally(() => { photoBusy--; const cbs = photoWaiting.get(key) || []; photoWaiting.delete(key); for (const cb of cbs) cb(photoCache.get(key)); photoPump(); });
  }
}
// cb(photo) is called at once with a cached answer, else after the lookup (photo is null when there is none)
function withPhoto(p, cb) {
  const key = photoKey(p); if (!key) { cb(null); return; }
  const have = photoStored(key);
  if (have !== undefined) { cb(have); return; }
  if (!photoWaiting.has(key)) { photoWaiting.set(key, []); photoQueue.push(key); }
  photoWaiting.get(key).push(cb); photoPump();
}
// a row looks its photo up when it scrolls into view, so a long list does not hit the API all at once
const photoWatcher = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { photoWatcher.unobserve(e.target); e.target._wantPhoto && e.target._wantPhoto(); }
}, { rootMargin: "200px" }) : null;
function whenVisible(node, fn) { if (photoWatcher) { node._wantPhoto = fn; photoWatcher.observe(node); } else fn(); }
function credit(photo, cls) {
  const c = el("span", cls || "credit"); c.append("photo ");
  const a = el("a", null, photo.by); a.href = photo.link; a.target = "_blank"; a.rel = "noopener"; c.append(a);
  return c;
}
function photoImg(photo, cls, alt) {
  const img = document.createElement("img"); img.className = cls; img.src = photo.large; img.width = photo.w; img.height = photo.h;
  img.alt = alt; img.loading = "lazy"; return img;
}

// ---- airline logos -------------------------------------------------------------------------------------------
const LOGO_URL = "https://www.flightaware.com/images/airline_logos/180px/";
const logoKnown = new Map();                  // code -> true/false once the browser has tried it
function airlineCode(p) { const m = /^([A-Z]{3})\d/.exec(p.flight || ""); return m ? m[1] : ""; }
// cb(img) when the airline's logo exists and has loaded; nothing when there is no airline or no logo for it
function withLogo(p, cls, cb) {
  const code = airlineCode(p); if (!code || logoKnown.get(code) === false) return;
  const img = document.createElement("img"); img.className = cls; img.alt = `${code} logo`; img.referrerPolicy = "no-referrer";
  img.onload = () => { logoKnown.set(code, true); cb(img); };
  img.onerror = () => logoKnown.set(code, false);
  img.src = `${LOGO_URL}${code}.png`;
}

// ---- rendering ------------------------------------------------------------------------------------------------
function factsLine(p) {
  const parts = [];
  if (p.alt) parts.push(`${Number(p.alt).toLocaleString("en-US")} ft`);
  if (p.speed) parts.push(`${p.speed} mph`);
  if (p.heading) parts.push(`heading ${p.heading}`);
  if (p.dist) parts.push(`${p.dist} mi away`);
  if (p.el) parts.push(`${Math.round(Number(p.el))}° up`);
  return parts.join(" · ");
}
// a post that names only the type designator (GLF6) gets the type table's name, its maker's shout lowered
function typeName(d) {
  if (!/^[A-Z0-9]{2,4}$/.test(d) || !AIRCRAFT_TYPES[d]) return d;
  return AIRCRAFT_TYPES[d][0].replace(/\b([A-Z]{3,})\b/g, (w) => w[0] + w.slice(1).toLowerCase()) + ` (${d})`;
}
function whatLine(p) { return [typeName(p.desc), p.operator, p.year].filter(Boolean).join(" · "); }
function headLine(p, badge) {
  const h = el("div", "head");
  const f = el("span", "flight", p.flight); h.append(f);
  if (badge) withLogo(p, "badge", (img) => f.prepend(img));
  if (p.routeWords) h.append(el("span", "route", p.routeWords));
  if (p.seen) h.append(el("span", "seen", `${nth(p.seen)} sighting`));
  return h;
}
function tagChips(p) {
  const t = el("div", "tags");
  for (const tag of p.tags) t.append(el("span", "sa-chip", tag.slice(1).replace(/([a-z])([A-Z0-9])/g, "$1 $2")));
  return t;
}
function whenLine(p) {
  const w = el("div", "when");
  const a = el("a", null, `${when(p.at)} (${ago(p.at)})`); a.href = p.link; a.title = "Open on Bluesky";
  w.append(a, ...networkLinks(p, false));
  return w;
}
// the post on each network it reached: "Bluesky · Threads · X" as links (the Bluesky one left out when the time already links it)
function networkLinks(p, withBluesky) {
  const where = { bluesky: p.link, ...linksFor(p) };
  const out = [];
  for (const net of withBluesky ? ["bluesky", "threads", "x"] : ["threads", "x"]) {
    if (!where[net]) continue;
    const a = el("a", null, NETWORK_NAMES[net]); a.href = where[net]; a.title = `Open on ${NETWORK_NAMES[net]}`;
    out.push(" · ", a);
  }
  if (!withBluesky) return out;
  out.shift(); return out;
}

let latest = null, posts = [], cursor = null;
const seen = new Set();
let primed = false;
const links = new Map();                 // Bluesky post rkey -> { threads, x }: the post's URL on the other networks
let linksCursor = null, linksPrimed = false;
function linksFor(p) { return links.get(p.uri.split("/").pop()) || {}; }

function renderLatest(p) {
  const box = $("latest"); box.replaceChildren();
  if (!p) { box.append(el("p", "muted", "Nothing posted yet.")); return; }
  box.append(headLine(p, true));                                // who it is above the pictures, the rest below
  const pics = el("div", "pics"); box.append(pics);
  if (p.full) {
    const img = document.createElement("img"); img.className = "shot"; img.src = p.full; img.alt = p.alt_text || `${p.flight} over the house`;
    img.addEventListener("click", () => openLightbox(p)); pics.append(img);
  }
  withPhoto(p, (photo) => {
    if (!photo || box.dataset.uri !== p.uri) return;
    const fig = el("figure", "photo"); fig.append(photoImg(photo, "plane", `${p.flight}, the aircraft itself`));
    const cap = el("figcaption"); cap.append(credit(photo)); fig.append(cap);
    fig.addEventListener("click", () => openLightbox(p)); pics.prepend(fig); pics.classList.add("two");
  });
  box.dataset.uri = p.uri;
  if (whatLine(p)) box.append(el("div", "what", whatLine(p)));
  if (factsLine(p)) box.append(el("div", "facts", factsLine(p)));
  if (p.tags.length) box.append(tagChips(p));
  box.append(whenLine(p));
}
function row(p, fresh) {
  const li = el("li", fresh ? "fresh" : null); li.tabIndex = 0; li.setAttribute("role", "button");
  // the picture: the screenshot (or the silhouette) first, the airline's logo over it, a photo of the airframe over that
  let pic, rank = 0;
  if (p.thumb) { pic = document.createElement("img"); pic.className = "thumb"; pic.src = p.thumb; pic.alt = ""; pic.loading = "lazy"; }
  else { pic = el("div", "nothumb"); pic.innerHTML = silhouette(p, 40, "currentColor", "currentColor", 0.4); }
  li.append(pic);
  const setPic = (node, r) => { if (r > rank) { pic.replaceWith(node); pic = node; rank = r; } };
  const body = el("div", "body");
  body.append(headLine(p));
  if (whatLine(p)) body.append(el("div", "what", whatLine(p)));
  const facts = el("div", "facts", [factsLine(p), ...p.tags.map((t) => t.slice(1).replace(/([a-z])([A-Z0-9])/g, "$1 $2"))].filter(Boolean).join(" · "));
  body.append(facts);
  whenVisible(li, () => {
    withLogo(p, "thumb logo", (img) => setPic(img, 1));
    withPhoto(p, (photo) => {
      if (!photo) return;
      const img = document.createElement("img"); img.className = "thumb plane"; img.src = photo.thumb; img.alt = `${p.flight}, the aircraft`; img.loading = "lazy";
      setPic(img, 2);
      facts.append(" · ", credit(photo, "credit"));
    });
  });
  li.append(body, el("div", "when", when(p.at)));
  const open = () => openLightbox(p);
  li.addEventListener("click", open);
  li.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); open(); } });
  return li;
}
function renderList(freshUris) {
  const ol = $("feed"); ol.replaceChildren(...posts.slice(1).map((p) => row(p, freshUris && freshUris.has(p.uri))));
  $("earlier-h").textContent = posts.length > 1 ? `Earlier (${posts.length - 1} more)` : "Earlier";
  $("more-row").hidden = !cursor;
}
function openLightbox(p) {
  const d = $("lb");
  $("lb-img").src = p.full || p.thumb || ""; $("lb-img").alt = p.alt_text || ""; $("lb-img").hidden = !(p.full || p.thumb);
  const ph = $("lb-photo"); ph.replaceChildren(); ph.hidden = true; d.dataset.uri = p.uri;
  withPhoto(p, (photo) => {
    if (!photo || d.dataset.uri !== p.uri) return;
    ph.append(photoImg(photo, "plane", `${p.flight}, the aircraft itself`));
    const cap = el("figcaption"); cap.append(credit(photo)); ph.append(cap); ph.hidden = false;
  });
  const t = $("lb-text"); t.replaceChildren(headLine(p, true));
  if (whatLine(p)) t.append(el("div", "what", whatLine(p)));
  if (factsLine(p)) t.append(el("div", "facts", factsLine(p)));
  if (p.tags.length) t.append(tagChips(p));
  $("lb-when").textContent = `${when(p.at)} (${ago(p.at)})`; $("lb-links").replaceChildren("Open on ", ...networkLinks(p, true));
  const i = posts.indexOf(p);
  $("lb-prev").hidden = i <= 0;                                  // newest: nothing newer
  $("lb-next").hidden = i < 0 || (i === posts.length - 1 && !cursor);   // oldest loaded, and Bluesky has no more
  d.scrollTop = 0;
  if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute("open", ""); }
}
// the next or previous sighting without closing: the arrow buttons, the arrow keys (left is newer, right is older, the
// way the list reads top to bottom), or a swipe on a phone; past the oldest loaded it asks Bluesky for more first
let lbStepping = false;
async function lbStep(dir) {
  const d = $("lb"); if (!d.open || lbStepping) return;
  let i = posts.findIndex((p) => p.uri === d.dataset.uri);
  if (i < 0) return;
  if (i + dir >= posts.length && cursor) { lbStepping = true; try { await loadMore(); } finally { lbStepping = false; } i = posts.findIndex((p) => p.uri === d.dataset.uri); }
  const q = posts[i + dir];
  if (q) openLightbox(q);
}
$("lb-close").addEventListener("click", () => $("lb").close());
$("lb-prev").addEventListener("click", (ev) => { ev.stopPropagation(); lbStep(-1); });
$("lb-next").addEventListener("click", (ev) => { ev.stopPropagation(); lbStep(1); });
$("lb").addEventListener("click", (ev) => { if (ev.target === $("lb")) $("lb").close(); });
document.addEventListener("keydown", (ev) => {
  if (!$("lb").open || ev.altKey || ev.ctrlKey || ev.metaKey) return;
  if (ev.key === "ArrowRight" || ev.key === "ArrowDown" || ev.key === "PageDown") { ev.preventDefault(); lbStep(1); }
  if (ev.key === "ArrowLeft" || ev.key === "ArrowUp" || ev.key === "PageUp") { ev.preventDefault(); lbStep(-1); }
});
let touch = null;
$("lb").addEventListener("touchstart", (ev) => { touch = ev.touches.length === 1 ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
$("lb").addEventListener("touchend", (ev) => {
  if (!touch) return;
  const dx = ev.changedTouches[0].clientX - touch.x, dy = ev.changedTouches[0].clientY - touch.y; touch = null;
  if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) lbStep(dx < 0 ? 1 : -1);   // a swipe left goes on to the older one
}, { passive: true });

// ---- the feed -------------------------------------------------------------------------------------------------
async function fetchFeed(cur) {
  const u = new URL(API); u.searchParams.set("actor", ACTOR); u.searchParams.set("limit", "50"); u.searchParams.set("filter", "posts_no_replies");
  if (cur) u.searchParams.set("cursor", cur);
  const r = await fetch(u, { cache: "no-store" });
  if (!r.ok) throw new Error(`Bluesky answered ${r.status}`);
  const j = await r.json();
  return { posts: (j.feed || []).filter((f) => !f.reason && f.post.author.handle === ACTOR).map(parsePost), cursor: j.cursor || null };
}
// the bot's sighting records, newest first (their keys start with the time): 100 cover more than a page of posts
async function fetchLinks(cur) {
  const u = new URL(RECORDS); u.searchParams.set("repo", ACTOR); u.searchParams.set("collection", MANIFEST); u.searchParams.set("limit", "100");
  if (cur) u.searchParams.set("cursor", cur);
  const r = await fetch(u, { cache: "no-store" });
  if (!r.ok) throw new Error(`Bluesky answered ${r.status}`);
  const j = await r.json();
  for (const rec of j.records || []) {
    const posts = (rec.value || {}).posts || {};
    if (typeof posts.bluesky !== "string") continue;
    const found = {};
    for (const net of ["threads", "x"]) if (typeof posts[net] === "string" && posts[net].startsWith("https://")) found[net] = posts[net];
    links.set(posts.bluesky.split("/").pop(), found);
  }
  if (!linksPrimed || cur) linksCursor = j.cursor || null;
  linksPrimed = true;
}
async function refresh() {
  try {
    const [got] = await Promise.all([fetchFeed(), fetchLinks().catch(() => {})]);   // no records yet is no reason to show nothing
    const fresh = new Set();
    for (const p of got.posts) if (!seen.has(p.uri)) { seen.add(p.uri); if (primed) fresh.add(p.uri); }
    // keep anything we had paged in beyond the first 50
    const known = new Map(posts.map((p) => [p.uri, p]));
    for (const p of got.posts) known.set(p.uri, p);
    posts = [...known.values()].sort((a, b) => b.at - a.at);
    if (!cursor) cursor = got.cursor;
    renderLatest(posts[0]); renderList(fresh);
    $("status").textContent = `Updated ${shortTime(new Date())} · checks Bluesky every 30 seconds · aircraft photos from planespotters.net · the receiver is readsb on a FlightAware Pro Stick`;
    // only a post from the last two minutes flies: a tab coming back from the background finds everything it missed
    // "new", and those have long gone by (Perch applies the same two minutes)
    if (primed) {
      let delay = 0;
      for (const p of posts.filter((x) => fresh.has(x.uri) && Date.now() - x.at < FLY_WITHIN_MS).reverse()) { setTimeout(() => flyPlane(p), delay); delay += 4000; }
    } else if (posts[0] && !demo.has("flyover")) {
      setTimeout(() => flyPlane(posts[0]), 600);              // the first load flies the newest sighting, however old
    }
    primed = true;
  } catch (e) {
    $("status").textContent = posts.length ? `Bluesky isn't answering (${e.message}); showing what was loaded.` : `Couldn't load the feed: ${e.message}`;
    if (!posts.length) $("latest").replaceChildren(el("p", "muted", "Bluesky isn't answering right now."));
  }
}
async function loadMore() {
  if (!cursor || $("more").disabled) return;
  $("more").disabled = true;
  try {
    const [got] = await Promise.all([fetchFeed(cursor), linksCursor ? fetchLinks(linksCursor).catch(() => {}) : null]);
    for (const p of got.posts) { seen.add(p.uri); if (!posts.some((x) => x.uri === p.uri)) posts.push(p); }
    posts.sort((a, b) => b.at - a.at); cursor = got.cursor; renderList();
  } catch (e) { $("status").textContent = `Couldn't load more: ${e.message}`; }
  $("more").disabled = false;
}
$("more").addEventListener("click", loadMore);

// ---- the flyover: the aircraft's silhouette crosses the banner the way the real one went ----------------------
// the silhouette crosses the band along the aircraft's real track: eastbound left to right, northbound straight up
function flyPlane(p) {
  const band = $("sky"); const r = band.getBoundingClientRect();
  const t = p.track != null ? Number(p.track) : COMPASS[p.heading];
  const rad = (isNaN(t) ? 90 : t) * Math.PI / 180;
  const size = Math.max(64, Math.min(110, innerWidth / 12)), W = innerWidth;
  // a straight line along the real track (0° north is up, 90° east is left to right) through the middle of the band,
  // from outside one edge of the screen to outside the other; speed is constant (the width in 7 s)
  const dx = Math.sin(rad), dy = -Math.cos(rad), m = 1.5 * size;
  const cx = innerWidth / 2, cy = r.top + r.height / 2;
  const span = (c, d, lo, hi) => d === 0 ? [-Infinity, Infinity] : [Math.min((lo - c) / d, (hi - c) / d), Math.max((lo - c) / d, (hi - c) / d)];
  const [ax, bx] = span(cx, dx, -m, innerWidth + m), [ay, by] = span(cy, dy, -m, innerHeight + m);
  const sIn = Math.max(ax, ay), sOut = Math.min(bx, by);
  const x0 = cx + sIn * dx - size / 2, y0 = cy + sIn * dy - size / 2, x1 = cx + sOut * dx - size / 2, y1 = cy + sOut * dy - size / 2;
  const rot = (isNaN(t) ? 90 : t), duration = Math.max(2500, (sOut - sIn) / innerWidth * 7000);
  const at = (f) => `translate(${x0 + (x1 - x0) * f}px, ${y0 + (y1 - y0) * f}px) rotate(${rot}deg)`;
  const [shape, scale] = markerFor(p);
  const fly = el("div", "flyover"); fly.innerHTML = flyoverHTML(shape, scale, size, typeDescFor(p), "#fff", "#1d2333");
  const svg = fly.firstElementChild; fly.style.width = svg.getAttribute("width") + "px"; fly.style.height = svg.getAttribute("height") + "px";
  document.body.append(fly);
  const a = fly.animate([{ transform: at(0), opacity: 0 }, { transform: at(0.08), opacity: 1, offset: 0.08 },
                         { transform: at(0.92), opacity: 1, offset: 0.92 }, { transform: at(1), opacity: 0 }],
                        { duration, easing: "cubic-bezier(.3,.1,.7,.9)", fill: "forwards" });
  a.onfinish = () => fly.remove();
}
// to try it: flyover(300, "Boeing 737-800") in the console, or ?flyover=300&type=B738 on the URL (a compass track, 0 north
// and 90 east, and a type designator or name, or one of the shape names in shapes.js such as glider or chinook)
window.flyover = (track, desc) => flyPlane({ track, desc: desc || "Boeing 737-800", flight: "DEMO" });
if (demo.has("flyover")) setTimeout(() => window.flyover(demo.get("flyover") || 300, demo.get("type") || ""), 1200);

let timer = null;
function start() { stop(); refresh(); timer = setInterval(refresh, POLL_MS); }
function stop() { if (timer) clearInterval(timer); timer = null; }
document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
start();
