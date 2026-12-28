# victorfateh.com

[![Netlify Status](https://api.netlify.com/api/v1/badges/e6253da7-47ca-4671-936f-455757a5cc3a/deploy-status)](https://app.netlify.com/sites/victorfateh/deploys)

Why overkill a portfolio when you don't have to?

Step 1

```shell
npm i 
```

Step 2

```shell
npm start
```

Open http://127.0.0.1:4173/ and leave the server running while editing. Parcel
automatically rebuilds and refreshes the page when HTML, CSS or JavaScript changes.
Development output goes into `.cache/dev/`, so production builds can run without
overwriting the local preview.

The Parcel static-files reporter copies `robots.txt` and the Windows tile icon into
both development and production output after each build. Restart the dev server
after editing these files, since the reporter does not watch static files for changes.

## Site icons

`assets/favicon.svg` is the editable vector source for the midnight-and-white VF
mark. The glyphs are paths, so exports do not depend on an installed font. Keep the
letters inside a circular crop and check readability at 16px and 32px.

- `favicon.ico`: a real ICO containing 16px, 32px and 48px images.
- `icon.png` and `icon-512.png`: 192px and 512px rounded-square PNG exports.
- `apple-touch-icon.png`: 180px with a solid square background; iOS applies its own mask.
- `mstile-150x150.png`: 150px with a solid square background for `browserconfig.xml`.

`scripts/parcel-namer-icons.cjs` preserves the public icon filenames while Parcel
continues to hash other assets for caching. Keep the icon URLs stable for search
crawlers. Export icons again after editing the SVG; do not upscale the old bitmap
or rename a PNG to `.ico`. Google may take days or weeks to refresh its cached icon.

## Search metadata and hosting

Netlify runs `npm run build` and publishes `dist/`, as configured in `netlify.toml`.
The preferred public URLs are `/`, `/resume`, `/philosophy` and `/travel` on
`https://www.victorfateh.com`. Keep navigation, canonical links, Open Graph URLs
and `sitemap.xml` consistent. The `.html` URLs remain available; the embedded
résumé document also points to `/resume` as its canonical page.

The homepage contains `WebSite`, `ProfilePage` and `Person` structured data.
Update it alongside the visible work history and search description if the role,
employer or profile links change. Set sitemap `lastmod` dates to actual significant
page changes, rather than the date of every build.

The Parcel preview serves page content but does not emulate Netlify redirects or
headers. Verify changes to those rules on Netlify. Google Search Console ownership
and indexing status have not yet been confirmed.

## Travel guides

Edit `travel-lists/*.txt`. Use `## Food` (or another category/destination) for
section headings, `Place name (optional notes)` for spots, and arrows for routes.
Blank lines are allowed between spots. `npm run dev` and `npm run build` regenerate
the embedded guide data; restart the dev server after editing a list. Update the
Travel page's `lastmod` in `sitemap.xml` when making significant changes to the notes.

Add new destinations to `CITIES` in `scripts/travel-guide.mjs`. Multi-destination
guides can use `sectionLocations: true` so map links search the section's locality.
The dark vector basemap uses [OpenFreeMap](https://openfreemap.org/) without an API
key, rendered through MapLibre's Leaflet adapter. Its local style is
`map-styles/travel-dark.json`: a quieter Dark Matter palette without buildings,
railways or extra icons, with street names appearing at close zooms. Style credits
and licenses are in `map-styles/LICENSE.txt`, linked below the map alongside data
attribution. Keep the MapLibre and adapter versions pinned and compatible.
If WebGL or the initial basemap load fails, it falls back to subdued OpenStreetMap
raster tiles; the pins and guide remain available. Follow the
[tile usage policy](https://operations.osmfoundation.org/policies/tiles/).

Venue pins use saved OpenStreetMap coordinates in `travel-lists/locations.json`.
There is no geocoding API call on page load or during a build. Each location records
the exact city ID, section and place name from the notes, its coordinates, and its
OpenStreetMap source URL. Confirm the correct branch and neighbourhood before adding
a location; leave ambiguous names and routes unpinned. If a name or section changes,
update the corresponding location as well. Notes and list order can change freely.
The coordinate data is attributed to OpenStreetMap contributors under ODbL 1.0.

Pins cluster at wider zoom levels. The category filters and guide search apply to
both the list and map. A venue listed in multiple categories shares a pin. The
mobile guide opens separately with “Show list”, leaving the map available to pan.
All notes remain searchable even when their location has not been matched.

Run `node scripts/travel-map-coverage.mjs` for coverage by city, or add `--csv` to
export unpinned entries with their notes and Google Maps search links for review.

Run `npm test` for travel search, link, coordinate and data regression checks; run
`npm run build` to produce the deployable `dist/` directory.

## Squad

`/squad` is a password-gated page for friends. It is linked from nowhere, carries
`noindex` (meta tag plus an `X-Robots-Tag` header in `netlify.toml`), and is
deliberately left out of `robots.txt` and `sitemap.xml`.

Past the password it opens on a landing with a tile for each thing there is to do.
Each has an address of its own, so a link can go straight to it and the browser's
Back button works:

| Address | Shows |
| --- | --- |
| `/squad` | the landing |
| `/squad#videos` | the video library |
| `/squad#<video id>` | the library, with that video playing |
| `/squad#game` | the game |

`squadRoute` in `scripts/squad-vault.mjs` turns an address into what to show. To add
another tile, give it an address there and a link in the `#hub` list in `squad.html`.

## Squad videos

The library holds unlisted Vimeo videos. This repo is public, so the list is
committed only in encrypted form:

1. Put one Vimeo link per line in `squad/videos.txt` (gitignored). Share links,
   manage links, player URLs and pasted embed codes all work; unlisted videos need
   the private hash in the link. Optionally override with `link | Title | YYYY-MM-DD`.
2. Run `npm run squad`. It fetches titles, upload dates and thumbnails from Vimeo's
   oEmbed endpoint, asks for the password (or reads `SQUAD_PASSWORD`), and writes
   `squad/vault.json`, encrypted with PBKDF2 and AES-GCM. A title naming a month
   or quarter with a year ("Q2 2020 | …", "Dec 2019 | …") uses that as its date
   instead of the upload date, for videos uploaded in bulk long after they were made.
3. Commit `squad/vault.json`. The page decrypts it in the browser.

The password is never stored in the repo. Run `npm run squad -- --decrypt` to print
the stored list back in `videos.txt` format. The gate stops casual visitors, not a
determined attacker who tries short passwords; the private Vimeo hash is the real
secret, so use Vimeo's domain-level embed restriction for anything sensitive.

## Squad game

The other tile is a small walk-around game. It loads only after the password has
worked, and its tile takes its name and picture from the game itself. It plays in
the page, in a frame as wide as the rest of the site, under the same Back link as
the videos. A small map of the whole town sits in a corner of the frame and opens
into the full map when pressed.

The game is not open yet. `GAME_LIVE` at the top of the script in `squad.html` is
`false`, so its tile is greyed out and says "Coming soon", and `#game` leads back
to the landing. It still plays on `localhost`; add `?soon` there to see the tile
as everyone else does. Set `GAME_LIVE` to `true` to open it. Until then, clicking the shut tile asks for a tester's code (kept as a hash in `TESTER_CODE`) and remembers a right answer on that browser.

It is about real people, so, like the video list, the repo holds it in two parts:

- `scripts/game/` is the engine: a tile map, a town and its people drawn in code,
  and a small script language for conversations and errands. It names no place and
  no person.
- The world it plays (map, characters, dialogue) is `squad/game/world.json`, which is
  gitignored. `npm run squad:game` checks it, then writes `squad/game.json`,
  compressed and encrypted with the same password as the videos. Commit that file.

`npm run squad:game -- --check` checks without writing: every door, person and item
must be reachable from the start, and every script must refer to things that exist.
`-- --map` prints the map one character per tile, which helps when placing things.
On a new machine, `-- --decrypt` restores `world.json` from the committed file.

Nothing in the game is an image file. The town is painted once as it looks on a
bright day, with whatever lines its streets (trees, poles, signs, bins) set out by
rule (`terrain.mjs`). Each frame is then lit for the hour on the game's clock:
cloud shadows by day, and dusk, lamps and lit windows only if the clock gets that
far, with a shower when the world's weather says so (`light.mjs`). A person is a short description
(hair, beard, build, clothes, expression) that draws both the walking figure
(`sprites.mjs`) and the close-up beside their lines (`faces.mjs`). Photographs of
anybody stay out of the repo, encrypted or not.

What a world may contain is listed above `validateWorld` in `scripts/game/world.mjs`.
`tests/game-world.test.mjs` exercises the rules with a made-up town. Keep it that
way: real names and dialogue belong in the world file only, never in code, comments,
tests or commit messages. A saved game is tied to the exact world it was played in,
so publishing a change to the world starts everyone from the beginning.
