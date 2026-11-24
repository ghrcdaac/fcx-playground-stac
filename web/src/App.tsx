import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CatalogHome } from "./components/CatalogHome";
import { DatasetView } from "./components/DatasetView";
import { FlightView } from "./components/FlightView";
import { Legend, PlaybackBar } from "./components/MapOverlays";
import { MetadataDrawer } from "./components/MetadataDrawer";
import { SearchView, type VizMatch } from "./components/SearchView";
import { Notice } from "./components/ui";
import { config } from "./config";
import { endOf, linksByRel, loadCatalog, loadCollections, loadItems, startOf } from "./stac/client";
import { colorRange, findFlightAssets, findTilesetAsset, timeSpan } from "./stac/pointcloud";
import type { Collection, Item, Loaded } from "./stac/types";
import { useAsync } from "./useAsync";
import { useGlobe } from "./useGlobe";
import { useHashRoute } from "./useHashRoute";
import { flightClock, viewBbox, type Appearance } from "./viewer/scene";

type Mode = "explore" | "search";
const NO_ITEMS: Loaded<Item>[] = [];

/** A collection's spatial extent as a stand-in item, so the map can draw it like a footprint. */
function collectionArea(c: Collection): Item {
  const b = c.extent.spatial.bbox[0] ?? [];
  const [w, s, e, n] = b.length === 6 ? [b[0]!, b[1]!, b[3]!, b[4]!] : [b[0]!, b[1]!, b[2]!, b[3]!];
  return {
    type: "Feature",
    stac_version: c.stac_version,
    id: c.id,
    links: [],
    assets: {},
    bbox: [w, s, e, n],
    properties: { datetime: null, title: c.title },
    geometry: { type: "Polygon", coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
  };
}

export function App() {
  const [mode, setMode] = useState<Mode>("explore");
  const [catalogUrl, setCatalogUrl] = useState(config.defaultCatalog);
  const [route, navigate] = useHashRoute();
  // Search results belong to one search form (one flight context); a new form starts empty.
  const [search, setSearch] = useState<{ key?: string; items: Item[] }>({ items: [] });
  const [resultId, setResultId] = useState<string>();
  const [hoveredId, setHoveredId] = useState<string>();
  const [metadata, setMetadata] = useState<unknown>();
  // Follow is per flight, so a newly opened flight (by click, link or Back) never shows it ticked.
  const [followedItemId, setFollowedItemId] = useState<string>();

  // Search defaults come from the open dataset and flight.
  const searchKey = `${route.collectionId ?? ""}/${route.itemId ?? ""}`;
  const results = search.key === searchKey ? search.items : NO_ITEMS;

  // Catalog -> datasets (a URL may also point straight at a single collection)
  const opened = useAsync(catalogUrl, async (signal) => {
    const root = await loadCatalog(catalogUrl, signal);
    const collections = root.type === "Collection" ? [root] : await loadCollections(root, signal);
    return { root, collections };
  });
  const collections = opened.data?.collections;
  const collection = collections?.find((c) => c.id === route.collectionId);

  // Dataset -> flights
  const flights = useAsync(collection?.selfHref, (signal) => loadItems(collection!, signal));
  const items = flights.data ?? NO_ITEMS;
  const item = items.find((i) => i.id === route.itemId);

  // A link to something that is not in the catalog
  const missing =
    collections && route.collectionId && !collection
      ? `There is no dataset "${route.collectionId}" in this catalog.`
      : flights.data && route.itemId && !item
        ? `There is no flight "${route.itemId}" in this dataset.`
        : undefined;

  // Clicks and hovers on the globe come from Cesium, outside React; a ref gives them current state.
  const latest = useRef({ mode, items, route });
  useEffect(() => {
    latest.current = { mode, items, route };
  }, [mode, items, route]);
  const onPickFootprint = useCallback(
    (id: string) => {
      const { mode, items, route } = latest.current;
      if (mode === "search") setResultId(id);
      else if (!route.collectionId) navigate({ collectionId: id });
      else if (items.some((i) => i.id === id)) navigate({ collectionId: route.collectionId, itemId: id });
    },
    [navigate],
  );
  const { containerRef, globe } = useGlobe(onPickFootprint, setHoveredId);

  // On the map: dataset areas on the home page, a dataset's flights while choosing one,
  // and search results while searching.
  const areas = useMemo(() => (collections ?? []).map(collectionArea), [collections]);
  const footprints =
    mode === "search" ? results : !route.collectionId ? areas : item ? NO_ITEMS : items;
  useEffect(() => {
    if (!globe) return;
    void globe.footprints.show(footprints);
    if (footprints.length) globe.footprints.flyTo(footprints);
  }, [globe, footprints]);
  const highlighted = hoveredId ?? (mode === "search" ? resultId : undefined);
  useEffect(() => {
    globe?.footprints.highlight(highlighted);
  }, [globe, highlighted, footprints]);

  // Flight -> point cloud (3D Tiles asset) and aircraft (CZML + glTF assets)
  const tilesetAsset = item && findTilesetAsset(item)?.[1];
  const range = useMemo(() => item && colorRange(item), [item]);
  const tileset = useAsync(globe && item && tilesetAsset ? item.id : undefined, async (signal) => {
    await globe!.cloud.load(tilesetAsset!.href, timeSpan(item!), range?.property, item!.bbox, signal);
    return true;
  });
  const flight = item && findFlightAssets(item);
  const aircraft = useAsync(globe && tileset.data && flight?.track ? item!.id : undefined, async (signal) => {
    await globe!.aircraft.load(flight!.track!.href, flight!.model?.href, signal);
    return true;
  });
  useEffect(() => {
    if (globe && !item) {
      globe.cloud.clear();
      globe.aircraft.clear();
    }
  }, [globe, item]);
  // The flight stays loaded while searching, but off the map, so the two views never mix.
  useEffect(() => {
    globe?.cloud.setVisible(mode === "explore");
    globe?.aircraft.setVisible(mode === "explore");
  }, [globe, mode, tileset.data, aircraft.data]);

  // How the points are drawn. Starts from the item's statistics; reset for each flight.
  const [look, setLook] = useState<{ itemId?: string; appearance?: Appearance }>({});
  const appearance = useMemo<Appearance>(
    () =>
      look.itemId === item?.id && look.appearance
        ? look.appearance
        : { color: range, threshold: range?.average, pointSize: 3 },
    [look, item, range],
  );
  useEffect(() => {
    if (tileset.data) globe?.cloud.setAppearance(appearance);
  }, [globe, tileset.data, appearance]);

  // For "Open in 3D": which catalog flight was made from which archive file (derived_from links)
  const vizIndex = useAsync(mode === "search" && collections ? catalogUrl : undefined, async (signal) => {
    const index = new Map<string, VizMatch>();
    for (const c of collections!) {
      for (const i of await loadItems(c, signal)) {
        for (const link of linksByRel(i, "derived_from")) {
          index.set(link.href, { collectionId: c.id, itemId: i.id, title: i.properties.title ?? i.id });
        }
      }
    }
    return index;
  });

  const following = !!item && followedItemId === item.id;
  const follow = (on: boolean) => {
    setFollowedItemId(on ? item?.id : undefined);
    globe?.aircraft.follow(on);
  };
  const sourceCollection = collection && linksByRel(collection, "via")[0]?.href.split("/").pop();
  const itemDates: [string, string] | undefined = item ? [startOf(item).slice(0, 10), endOf(item).slice(0, 10)] : undefined;

  const go = (collectionId?: string, itemId?: string) => {
    follow(false);
    setHoveredId(undefined);
    navigate({ collectionId, itemId });
  };
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    follow(false);
    if (globe?.viewer.clock.shouldAnimate) flightClock.togglePlay(globe.viewer);
    setHoveredId(undefined);
    setMode(next);
  };
  const openCatalog = (url: string) => {
    go(undefined);
    setCatalogUrl(url);
  };
  const openInExplore = (match: VizMatch) => {
    switchMode("explore");
    go(match.collectionId, match.itemId);
  };


  return (
    <div className="app">
      <header className="topbar">
        <button type="button" className="brand" onClick={() => (switchMode("explore"), go(undefined))} title="Home">
          <span className="brand-name">FCX Playground</span>
          <span className="brand-sub">Point clouds with STAC</span>
        </button>
        <nav className="modes" aria-label="Mode">
          <button type="button" aria-pressed={mode === "explore"} onClick={() => switchMode("explore")}>
            Explore
          </button>
          <button type="button" aria-pressed={mode === "search"} onClick={() => switchMode("search")}>
            Search archive
          </button>
        </nav>
      </header>

      <aside className="sidebar">
        {mode === "explore" ? (
          item && collection ? (
            <FlightView
              key={item.id}
              collection={collection}
              item={item}
              range={range}
              appearance={appearance}
              onAppearance={(a) => setLook({ itemId: item.id, appearance: a })}
              customized={look.itemId === item.id}
              onResetAppearance={() => setLook({})}
              loading={tileset.loading ? "Loading point cloud" : aircraft.loading ? "Loading aircraft track" : undefined}
              error={
                !tilesetAsset
                  ? "This item has no 3D Tiles asset to draw."
                  : (tileset.error && `Could not load the point cloud: ${tileset.error}`) ||
                    (aircraft.error && `Could not load the aircraft track: ${aircraft.error}`)
              }
              onBack={() => go(collection.id)}
              onShowMetadata={setMetadata}
            />
          ) : collection ? (
            <DatasetView
              collection={collection}
              items={items}
              loading={flights.loading}
              error={flights.error ? `Could not load flights: ${flights.error}` : missing}
              hoveredId={hoveredId}
              onHover={setHoveredId}
              onBack={() => go(undefined)}
              onSelect={(i) => go(collection.id, i.id)}
              onShowMetadata={setMetadata}
            />
          ) : (
            <>
              <CatalogHome
                catalog={opened.data?.root}
                collections={collections ?? []}
                catalogUrl={catalogUrl}
                onOpenCatalog={openCatalog}
                onSelect={(c) => go(c.id)}
                hoveredId={hoveredId}
                onHover={setHoveredId}
                onShowMetadata={setMetadata}
              />
              <Notice
                loading={opened.loading ? "Opening catalog" : undefined}
                error={(opened.error && `Could not open the catalog: ${opened.error}`) || missing}
              />
            </>
          )
        ) : (
          <SearchView
            key={searchKey}
            apiRoot={config.stacApi}
            defaultCollection={sourceCollection}
            defaultDates={itemDates}
            getViewBbox={() => (globe ? viewBbox(globe.viewer) : undefined)}
            results={results}
            onResults={(r) => {
              setSearch({ key: searchKey, items: r });
              setResultId(undefined);
            }}
            selectedId={resultId}
            hoveredId={hoveredId}
            onHover={setHoveredId}
            onSelect={(r) => {
              setResultId(r.id);
              if (globe) globe.footprints.flyTo([r]);
            }}
            vizIndex={vizIndex.data}
            onOpenIn3D={openInExplore}
            onShowMetadata={setMetadata}
          />
        )}
      </aside>

      <main className="map">
        <div className="globe" ref={containerRef} />
        <p className="map-help" aria-hidden="true">
          Drag to move · Scroll to zoom · Ctrl + drag to tilt
        </p>
        {mode === "explore" && item && tileset.data && globe && (
          <>
            {range && <Legend range={appearance.color ?? range} label="Reflectivity" />}
            <PlaybackBar viewer={globe.viewer} hasAircraft={!!aircraft.data} following={following} onFollow={follow} />
          </>
        )}
      </main>

      {metadata !== undefined && <MetadataDrawer value={metadata} onClose={() => setMetadata(undefined)} />}
    </div>
  );
}
