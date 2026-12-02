# STAC for 3D point clouds

Describe 3D point clouds from field campaigns with **STAC** (SpatioTemporal Asset Catalog), then find them and look at them on an interactive globe.

This repository is a small, self-contained companion to the Field Campaign Explorer (FCX). It uses real airborne radar and lidar data from two field campaigns:

| Campaign | Instrument | What it measures | Flights |
|---|---|---|---|
| OLYMPEX (2015, Washington State) | CRS, 94 GHz cloud radar | Reflectivity (dBZ) | 10 |
| OLYMPEX | CPL, backscatter lidar | Attenuated backscatter | 10 |
| GOES-R PLT (2017, continental US) | CRS | Reflectivity (dBZ) | 1 |
| GOES-R PLT | CPL | Attenuated backscatter | 1 |

## What's inside

```
python/      fcxstac: builds a STAC catalog from 3D Tiles point clouds (with tests)
catalog/     The generated static STAC catalog (4 collections, 22 items)
web/         FCX Playground viewer: browse the catalog, search a STAC API, replay flights in 3D (CesiumJS)
notebooks/   Jupyter notebooks that walk through STAC and the catalog builder step by step
```

## Quick vocabulary

- **Point cloud**: a set of 3D points, each with values such as radar reflectivity and time.
- **3D Tiles**: an open format for streaming large 3D data to a browser, split into tiles at several levels of detail. `tileset.json` is the entry point; `.pnts` files hold the points.
- **CesiumJS**: an open-source JavaScript library for 3D globes. It reads 3D Tiles natively.
- **STAC**: a JSON standard for describing geospatial data so it can be searched and reused.
  - **Catalog**: a set of links to collections.
  - **Collection**: one dataset, with its overall area and time span.
  - **Item**: one granule (here, one flight). It has a footprint, a time range and properties.
  - **Asset**: a file an item points to, such as the `tileset.json`.
- **Static catalog vs. STAC API**: a static catalog is plain JSON files linked together. A STAC API is a server with a `/search` endpoint.

## How the pieces fit

```
Archive (data center)                     This repository
─────────────────────                     ───────────────
STAC API: CMR-STAC  ◄──── derived_from ──── Item: one flight
  └ NetCDF files (login)                     ├ pc:count, pc:type, pc:statistics  (Point Cloud extension)
                                             ├ 3D bbox, start/end time, footprint
        convert (FCX pipeline)               └ asset "tileset" ──► 3D Tiles on S3 ──► CesiumJS viewer
```

Each item has up to three visual assets: the point cloud (`tileset`, 3D Tiles), the aircraft track (`flight_track`, CZML with time-tagged position and attitude), and an aircraft model (`aircraft_model`, glTF). Press play in the viewer and the ER-2 flies its track while the radar or lidar points appear as they were measured.

Each item records where the visualization came from (`derived_from` links to the archived source files), what it contains (point count, sensor type, attribute schema), and what range its values cover (`pc:statistics`). The viewer uses those statistics to choose a color scale without reading a single point.

## Run it

### Viewer

Requires Node.js 22 or newer.

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173/fcx-playground-stac/. A Cesium ion token is **optional**. Without one the globe uses OpenStreetMap imagery. With one (in `web/.env.local`, see `.env.example`) you also get global terrain and satellite imagery.

### Deploy (S3 static website)

No backend is needed: the build is static files, and the browser reads the point clouds, flight tracks and the archive's STAC API directly.

The app's folder is set by `"homepage"` in `web/package.json` (`/fcx-playground-stac/`), as in our other web apps. Every script, Cesium file and the catalog load from that folder. To deploy somewhere else, change `homepage`, or set `BASE_PATH` for one build (`BASE_PATH=/ npm run build` for a bucket root).

```bash
cd web
npm ci
npm run build
aws s3 sync dist/ s3://<bucket>/fcx-playground-stac/ --delete
aws s3 cp dist/index.html s3://<bucket>/fcx-playground-stac/index.html --cache-control no-cache
```

Links such as `/fcx-playground-stac/#/olympex-crs/olympex-crs-20151203` keep the route after the `#`, so S3 needs no redirect rules.

### Catalog builder

Requires Python 3.12 or newer.

```bash
cd python
python -m venv .venv
.venv/bin/pip install -e ".[dev]"      # Windows: .venv\Scripts\pip
.venv/bin/fcxstac build --config datasets.json --out ../catalog
.venv/bin/pytest
```

The build reads tile headers with HTTP range requests (a few KB per tile). It also reads every reflectivity value once to compute statistics, which takes several minutes. Use `--no-stats` to skip that step.

### Notebooks

```bash
pip install -r notebooks/requirements.txt
jupyter lab notebooks/
```

## Adding your own data

1. Convert your point cloud to 3D Tiles (`tileset.json` + `.pnts`) and host it where browsers can read it (CORS enabled).
2. Add an entry to `python/datasets.json`: tileset URL, dates, sensor type, and the property to color by.
3. Run `fcxstac build`, then open the new `catalog/catalog.json` in the viewer, or paste any catalog URL into the viewer's Catalog box.

## Notes and open questions

- STAC has no registered media type for 3D Tiles yet. Assets here use `application/json` with role `visual`, plus `fcx:format: "3d-tiles"`. A shared convention would help every 3D viewer.
- A handful of fields (`fcx:color_property`, `fcx:epoch`, …) aren't covered by any existing STAC extension. They're namespaced so they're easy to spot and replace.
- The original FCX tiler stored heights multiplied by π/180. `fcxstac` corrects for this (`heights_in_radians` in `datasets.json`).
- The original FCX tiler also gives every point its own `BATCH_ID` (0, 1, 2, …). That makes CesiumJS style each point on the CPU and hides the point properties from GPU shaders. The viewer drops these redundant IDs as tiles download (`web/src/viewer/pnts.ts`), which is what makes coloring and flight replay smooth. Fixing it in the tiler would remove the need.
- The viewer draws a frame only when something changes (Cesium's request render mode), and colors and replay run in a GPU shader, so moving sliders or playing a flight does not recompile anything.

## License

Apache License 2.0. See [LICENSE](LICENSE).
