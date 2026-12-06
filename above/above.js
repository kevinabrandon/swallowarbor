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

const ACTOR = "above.swallowarbor.com";
const API = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed";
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
function when(d) { return fmtKey.format(d) === fmtKey.format(new Date()) ? shortTime(d) : `${fmtDay.format(d)}, ${shortTime(d)}`; }
const place = (code) => AIRPORTS[code] || code;

// ---- one post, taken apart ----------------------------------------------------------------------------------
// "#QXE2249 SAN-SBP, Embraer ERJ-170-200 (long wing) (Horizon Air, 2017) : 0.5 mi away @ 3575 ft and 53.0° frm hrzn,
//  heading N @ 243mi/h 23:25:09. #AfterHours #WelcomeHome #AboveSwallowArbor ..." (older posts lack the type part)
// a US registration, or a hyphenated one (C-GABC, G-ABCD, VH-ABC): a flight that is one names the airframe itself
const REGISTRATION = /^(N[1-9]\d{0,4}[A-Z]{0,2}|[A-Z0-9]{1,2}-[A-Z0-9]{2,5})$/;
const FACTS = /([\d.]+) mi away @ (\d+) ft and ([\d.]+)° frm hrzn, heading ([NSEW]{1,3}) @ (\d+)\s*mi\/h (\d\d:\d\d:\d\d)/;
function parsePost(item) {
  const post = item.post, r = post.record || {}, text = r.text || "";
  const allTags = [...text.matchAll(/#[A-Za-z0-9_]+/g)].map((m) => m[0]);
  const tags = allTags.slice(1).filter((t) => !CONSTANT_TAGS.has(t));
  const body = text.replace(/(\s*#[A-Za-z0-9_]+)+\s*$/, "").trim();
  const head = body.match(/^#(\S+)(?: ([A-Z0-9]{3,4}(?:-[A-Z0-9]{3,4})+))?(?:, (.*?) \(([^()]*)\))? : /)
            || body.match(/^(Unidentified aircraft)()()() /);
  const facts = body.match(FACTS) || [];
  let operator = "", year = "";
  if (head && head[4]) {
    const oy = head[4].match(/^(.*?)(?:, (\d{4}))?$/);
    operator = oy[1] === "?" ? "" : oy[1]; year = oy[2] || "";
  }
  const desc = head && head[3] && head[3] !== "?" ? head[3] : "";
  const img = (post.embed && post.embed.images && post.embed.images[0]) || null;
  const legs = head && head[2] ? head[2].split("-") : [];
  const alt = img ? img.alt || "" : "";
  const flight = head ? head[1] : body.split(" ")[0].replace(/^#/, "");
  const regM = alt.match(/registration ([A-Z0-9-]+)/), hexM = alt.match(/\bhex ([0-9A-F]{6})\b/);
  const reg = regM ? regM[1] : REGISTRATION.test(flight) ? flight : "";
  return {
    uri: post.uri, link: `https://bsky.app/profile/${ACTOR}/post/${post.uri.split("/").pop()}`,
    at: new Date(r.createdAt || post.indexedAt), text,
    flight, reg, hex: hexM ? hexM[1] : "",
    route: legs, routeWords: legs.length ? legs.map(place).join(" to ") : "",
    desc, operator, year, tags,
    dist: facts[1] || "", alt: facts[2] || "", el: facts[3] || "", heading: facts[4] || "", speed: facts[5] || "",
    thumb: img ? img.thumb : "", full: img ? img.fullsize : "", alt_text: img ? img.alt || "" : "",
    ratio: img && img.aspectRatio ? img.aspectRatio.width / img.aspectRatio.height : 1,
  };
}

// ---- the silhouette: the type designator when the post names one, else the type's long name in tar1090's table ----
const TYPE_NAMES = {};
for (const [code, [name]] of Object.entries(AIRCRAFT_TYPES)) if (!(name.toUpperCase() in TYPE_NAMES)) TYPE_NAMES[name.toUpperCase()] = code;
function markerFor(p) {
  const d = (p.desc || "").trim();
  let code = /^[A-Z0-9]{2,4}$/.test(d) && AIRCRAFT_TYPES[d] ? d : TYPE_NAMES[d.toUpperCase()] || "";
  if (code) { const t = AIRCRAFT_TYPES[code]; return planeMarker("", code, t[1], t[2]); }
  const s = d.toLowerCase();
  if (/helicopter|ec-1|bell 2|bell 4|sikorsky|robinson|airbus helicopters|agusta|eurocopter/.test(s)) return ["helicopter", 1];
  if (/747|a-?380|777|787|a-?330|a-?350|dc-10|md-11|767/.test(s)) return ["heavy_2e", 0.96];
  if (/citation|gulfstream|challenger|global|learjet|falcon|phenom|hawker|legacy|praetor/.test(s)) return ["jet_swept", 0.96];
  if (/king air|caravan|pc-12|metro|twin|baron|pilatus|tbm|kodiak/.test(s)) return ["twin_large", 0.96];
  if (/cessna|cirrus|piper|bonanza|diamond|mooney|beech|grumman|american aa|rv-|skyhawk/.test(s)) return ["cessna", 1];
  if (!d && /^[A-Z]{3}\d/.test(p.flight)) return ["airliner", 0.96];
  return d ? ["airliner", 0.96] : ["cessna", 1];
}
// the rotors to lay over a silhouette, as fractions of its box: centre x and y, radius (of the box's height) and blade count.
// tar1090 drew the blades into the outlines, so a translucent disc hides them and these turn on top.
const ROTORS = {
  helicopter: [[.5, .5, .29, 4]], v22_slow: [[.25, .45, .2, 3], [.75, .45, .2, 3]], v22_fast: [[.25, .45, .2, 3], [.75, .45, .2, 3]],
  chinook: [[.5, .3, .27, 3], [.5, .72, .27, 3]],
};
function rotorOverlay(name, widthPx, heightPx, fill, stroke) {
  const rotors = ROTORS[name]; if (!rotors) return "";
  const W = +widthPx, H = +heightPx;
  const one = ([x, y, r, n]) => {
    const R = r * H, blades = Array.from({ length: n }, (_, i) =>
      `<path transform="rotate(${360 * i / n})" d="M ${-.06 * R} 0 L ${-.035 * R} ${-R} L ${.035 * R} ${-R} L ${.06 * R} 0 Z" fill="${fill}" stroke="${stroke}" stroke-width="0.8" paint-order="stroke"/>`).join("");
    return `<g transform="translate(${x * W} ${y * H})"><circle r="${R * 1.06}" fill="${fill}" opacity="0.5"/><g class="rotor">${blades}`
      + `<circle r="${.09 * R}" fill="${fill}" stroke="${stroke}" stroke-width="0.8"/></g></g>`;
  };
  return `<svg class="rotor-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${rotors.map(one).join("")}</svg>`;
}
// where each silhouette's engines sit, as fractions of its box (x from the left, y from the top); a trail hangs from
// each. Shapes not listed get trails from the engine count in the type description (L2J: two), else one from the tail.
const ENGINES = {
  airliner: [[.37, .48], [.63, .48]], b737: [[.33, .5], [.67, .5]], b738: [[.33, .5], [.67, .5]], b739: [[.33, .5], [.67, .5]],
  e737: [[.33, .5], [.67, .5]], p8: [[.33, .5], [.67, .5]], a319: [[.35, .5], [.65, .5]], a320: [[.35, .5], [.65, .5]], a321: [[.35, .5], [.65, .5]],
  heavy_2e: [[.35, .53], [.65, .53]], a332: [[.35, .53], [.65, .53]], a359: [[.35, .53], [.65, .53]], e390: [[.34, .58], [.66, .58]],
  heavy_4e: [[.22, .62], [.37, .55], [.63, .55], [.78, .62]], a380: [[.2, .6], [.37, .53], [.63, .53], [.8, .6]],
  b707: [[.17, .62], [.35, .55], [.65, .55], [.83, .62]], md11: [[.35, .6], [.65, .6], [.5, .82]],
  jet_swept: [[.3, .62], [.7, .62]], jet_nonswept: [[.33, .6], [.67, .6]],
  twin_small: [[.32, .5], [.68, .5]], twin_large: [[.33, .5], [.67, .5]], c130: [[.25, .5], [.4, .5], [.6, .5], [.75, .5]],
  c17: [[.27, .46], [.4, .42], [.6, .42], [.73, .46]], c5: [[.22, .47], [.38, .4], [.62, .4], [.78, .47]], a400: [[.3, .38], [.4, .38], [.6, .38], [.7, .38]],
  b52: [[.22, .5], [.33, .45], [.67, .45], [.78, .5]], p3_orion: [[.28, .3], [.4, .3], [.6, .3], [.72, .3]], lancaster: [[.3, .45], [.4, .45], [.6, .45], [.7, .45]],
  e3awacs: [[.32, .55], [.4, .55], [.6, .55], [.68, .55]],
  helicopter: [], chinook: [], apache: [], blackhawk: [], puma: [], tiger: [], mil24: [], dauphin: [], gazelle: [], gyrocopter: [],
  v22_slow: [], v22_fast: [], balloon: [], blimp: [], glider: [], para: [],
};
const BY_COUNT = { 2: [[.35, .55], [.65, .55]], 3: [[.35, .6], [.65, .6], [.5, .85]], 4: [[.2, .62], [.37, .55], [.63, .55], [.8, .62]] };
function engineTrails(name, desc) {
  const pts = ENGINES[name] || BY_COUNT[(desc || "").charAt(1)] || [[.5, .92]];
  return pts.map(([x, y]) => `<i class="trail" style="left:calc(${x * 100}% - 2.5px);top:${y * 100}%"></i>`).join("");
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
  w.append(a);
  return w;
}

let latest = null, posts = [], cursor = null;
const seen = new Set();
let primed = false;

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
  $("lb-when").textContent = `${when(p.at)} (${ago(p.at)})`; $("lb-link").href = p.link;
  if (d.showModal) d.showModal(); else d.setAttribute("open", "");
}
$("lb-close").addEventListener("click", () => $("lb").close());
$("lb").addEventListener("click", (ev) => { if (ev.target === $("lb")) $("lb").close(); });

// ---- the feed -------------------------------------------------------------------------------------------------
async function fetchFeed(cur) {
  const u = new URL(API); u.searchParams.set("actor", ACTOR); u.searchParams.set("limit", "50"); u.searchParams.set("filter", "posts_no_replies");
  if (cur) u.searchParams.set("cursor", cur);
  const r = await fetch(u, { cache: "no-store" });
  if (!r.ok) throw new Error(`Bluesky answered ${r.status}`);
  const j = await r.json();
  return { posts: (j.feed || []).filter((f) => !f.reason && f.post.author.handle === ACTOR).map(parsePost), cursor: j.cursor || null };
}
async function refresh() {
  try {
    const got = await fetchFeed();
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
$("more").addEventListener("click", async () => {
  if (!cursor) return;
  $("more").disabled = true;
  try {
    const got = await fetchFeed(cursor);
    for (const p of got.posts) { seen.add(p.uri); if (!posts.some((x) => x.uri === p.uri)) posts.push(p); }
    posts.sort((a, b) => b.at - a.at); cursor = got.cursor; renderList();
  } catch (e) { $("status").textContent = `Couldn't load more: ${e.message}`; }
  $("more").disabled = false;
});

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
  const shape = markerFor(p)[0];
  const fly = el("div", "flyover"); fly.innerHTML = engineTrails(shape, typeDescFor(p)) + silhouette(p, size, "#fff", "#1d2333", 0.5);
  const pic = fly.querySelector("svg");
  fly.insertAdjacentHTML("beforeend", rotorOverlay(shape, pic.getAttribute("width"), pic.getAttribute("height"), "#fff", "#1d2333"));
  const svg = fly.firstElementChild; fly.style.width = svg.getAttribute("width") + "px"; fly.style.height = svg.getAttribute("height") + "px";
  document.body.append(fly);
  const a = fly.animate([{ transform: at(0), opacity: 0 }, { transform: at(0.08), opacity: 1, offset: 0.08 },
                         { transform: at(0.92), opacity: 1, offset: 0.92 }, { transform: at(1), opacity: 0 }],
                        { duration, easing: "cubic-bezier(.3,.1,.7,.9)", fill: "forwards" });
  a.onfinish = () => fly.remove();
}
// to try it: flyover(300, "Boeing 737-800") in the console, or ?flyover=300&type=B738 on the URL (a compass track, 0 north
// and 90 east, and a type designator or name)
window.flyover = (track, desc) => flyPlane({ track, desc: desc || "Boeing 737-800", flight: "DEMO" });
if (demo.has("flyover")) setTimeout(() => window.flyover(demo.get("flyover") || 300, demo.get("type") || ""), 1200);

let timer = null;
function start() { stop(); refresh(); timer = setInterval(refresh, POLL_MS); }
function stop() { if (timer) clearInterval(timer); timer = null; }
document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));
start();
