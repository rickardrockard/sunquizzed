# The map's data

`build.sh` makes `backend/src/main/resources/map` from [Natural Earth](https://www.naturalearthdata.com) (public domain) and `corrections.json`. Run it after a change to either, and commit what it made. Never edit those files by hand.

The backend serves them as `GET /api/map/<hash>/<file>`; the hash is `mapVersion` in `GET /api/info`.

## Files

| File | Holds |
|---|---|
| `countries.json` | TopoJSON: every country, 1:50m; those under 1,500 km² 1:10m, as a pin must be inside |
| `regions/<country id>.json` | TopoJSON: its regions, 1:10m, simplified. Only a country with two or more has one |
| `regions.json` | `[[id, sv, en], ...]`: all regions, for the search |
| `places.json` | `[[sv, en, country id, lon, lat, thousands of people, capital 1 or 0, id], ...]`, capitals first, then by size. The id is `p` and Natural Earth's `ne_id` |
| `facts.json` | By country id: what only the studio, the server and typed answers need, see below |
| `water.json` | TopoJSON: `objects.rivers` and `objects.lakes`, without names |

**Areas** (`countries.json`, `regions/`): [TopoJSON](https://github.com/topojson/topojson-specification) with a `transform`, so arcs are delta-encoded integers. All are in `objects.areas.geometries`, sorted by `id`:

```json
{"type":"MultiPolygon","id":"SE-M","properties":{"sv":"Skåne län","en":"Skåne","at":[13.6,55.9],"rank":6},"arcs":[[[0]]]}
```

`at` is `[lon, lat]`, where the name goes; a lower `rank` matters more. `type` is `Polygon` or `MultiPolygon`. No ring crosses the 180th meridian: such an area is cut there.

## Facts

```json
{"RU":{"continents":["europe","asia"],"sides":["europe","asia"],"state":true,"also":["Russian Federation"]},
 "MT":{"continents":["europe"],"state":true,"island":true}}
```

`continents`: those it is counted to from the start, of `africa`, `asia`, `europe`, `north-america`, `south-america`, `oceania`. `sides`: the two that it lies on, for one on two. `state`: a member of the UN, Vatican City, Kosovo, Palestine or Taiwan, listed in `corrections.json`; each has one capital. `island`: a state without a land border and under 6,000 km². `also`: other names to type, beside `sv` and `en`. `capitalAlso`: the same for its capital. What is false or empty is left out.

**Island groups.** A country of at least 5 islands, each under 500 km², some 200 km or more apart, is judged and marked by a line around them: its geometry in `objects.areas` is that line (`"group": true` in its properties), and all inside it is the country. The islands are in `objects.islets`, with the same ids, only to be drawn as land. Islands within 500 km of each other, directly or by others, share a line, which passes 25 km outside them. The build fails if a line goes over another country's land.

## Ids

ISO 3166 (`SE`, `SE-M`), `XK` for Kosovo. Where ISO has none: countries `X~...`, regions `<country id>-~...`. A country's id has no dash and a region's has one: what comes before it is its country's id, which names the region's file.

An id is never given a new meaning, and the build fails if one would vanish. When a region ends, it has to stay in its file, marked `"old": true` in its properties (not offered or drawn, but still judged): teach `build.mjs` that with the first such correction.
