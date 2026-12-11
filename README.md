# swallowarbor.com

The public page for Swallow Arbor, served by GitHub Pages at https://swallowarbor.com.

Plain static HTML, no build step: edit `index.html`, push to `main`, and Pages redeploys it in about a minute.

- `CNAME` tells GitHub Pages which custom domain this site answers to. Do not delete it; Pages reads it on every deploy.
- `.nojekyll` disables the Jekyll build so that dot-directories such as `.well-known/` are served as-is.

The domain is registered at GoDaddy and its DNS is at Cloudflare. The records, the Bluesky handle that uses the domain, and the deployment notes are in the private homelab repo under `services/swallowarbor/`.

## above/: the planes overhead

https://swallowarbor.com/above/ (and https://above.swallowarbor.com, which redirects there) is the feed of the
[@above.swallowarbor.com](https://bsky.app/profile/above.swallowarbor.com) Bluesky account, the bot that posts every
aircraft the house's ADS-B receiver tracks overhead, in the site's own look. It is a static page: `above/above.js`
reads the account's posts from Bluesky's public API in the browser (`app.bsky.feed.getAuthorFeed`, no key, CORS
open) and the screenshots come from Bluesky's CDN. The newest post's screenshot leads, with the flight, the route in
words, the aircraft and the numbers taken from the post's text; the rest are a list, and a click on any opens its
screenshot; from there the arrow buttons, the arrow keys or a swipe go to the next sighting without closing. The bot
posts to Threads too, and the interesting sightings to X, and writes a public record per posted sighting into its
Bluesky repository (AboveTustin's `[bluesky] manifest`: the sighting's id and the URL of each post it became); the page
lists those records beside the feed (`com.atproto.repo.listRecords` on bsky.social, no key) and each sighting offers
"Bluesky · Threads · X" where the post exists. It checks again every 30 seconds, and a post that is new since the last check flies the aircraft's
silhouette across the banner, in a straight line along the heading the post reports (north is up); the first load flies the newest sighting whatever its age. Every rotorcraft's rotors spin, a V-22's and a Chinook's two included: tar1090 painted the blades into the outlines, so the flyover cuts them away with an SVG mask (a wedge along each painted blade, fitted to the drawn pixels; the Chinook's blades are separate paths and are dropped) and lays turning blades over a faint disc at each hub. A trail hangs behind each engine, placed per silhouette (two behind a 737's wing pods or a Gulfstream's tail pods, four behind a 747, one from a Cessna's tail, none for a helicopter); a shape without a listed position gets one per engine from tar1090's type description.

Photos of the airframes come from [planespotters.net](https://www.planespotters.net)'s public API, looked up from
the browser the way tar1090 does it (by the registration or 24-bit address the bot writes into the screenshot's
alt text; for older posts, by the flight when it is a registration). Their terms: the thumbnail as served, the
photographer named, a link back; no other use of the picture. The photo is the row's thumbnail and leads the
newest sighting and the lightbox, the screenshot beside or below it. A row without a photo shows the airline's logo
(FlightAware's, by the three-letter code that starts an airline callsign, loaded straight by the browser), and
without either the screenshot's thumbnail; the newest sighting and the lightbox carry the logo as a badge. Lookups are cached in the browser for a
week (a day when there is no photo), run two at a time, and only for rows that have scrolled into view.

- `above/shapes.js`: the silhouettes and the type-to-shape tables from
  [tar1090](https://github.com/wiedehopf/tar1090)'s `markers.js` (GPL-2.0, Matthias Wirth and contributors, after
  FlightAware's dump1090; the A320 and 737 shapes by pimlie), with our own tail: the shape chooser, the SVG builder, the
  tables of where each shape's engines and rotors sit, and the flyover's markup. Generated, not hand-edited: the
  generator lives in the private perch repo (`tools/make_shapes.py`). That file stays GPL-2.0.
- `above/shapes.html`: the gallery, every shape held still with its trails and rotors, and the types that map to it.
  The flyover demo takes a shape name as well as a designator: `?flyover=90&type=chinook`.
- `above/aircraft-types.js`: ICAO type designator to name, description and wake category, tar1090-db's table, used to
  match a post's aircraft name to a shape.
- `above/airports.js`: IATA code to place ("San Luis Obispo, CA"), from [OurAirports](https://ourairports.com/data/),
  public domain.
- Try the flyover: `?flyover=300&type=B738` on the URL (a compass track, 0 north and 90 east, and a type).

## Look

The page follows the Swallow Arbor design (Dusk theme, Young Serif for the name, Figtree for text). `swallow.css`
is a copy of the shared stylesheet generated in the homelab repo (`design/swallow.css`); replace it from there
rather than editing it here. The photo in `img/` is the view west at sunset, with its location metadata
removed; anything added to this public repo must not identify the house.
