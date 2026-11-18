import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CatalogHome } from "./components/CatalogHome";
import { DatasetView } from "./components/DatasetView";
import { FlightView } from "./components/FlightView";
import { Legend, MetadataDrawer, PlaybackBar } from "./components/MapOverlays";
import { SearchView } from "./components/SearchView";
import { Notice } from "./components/ui";
import { config } from "./config";
import { endOf, linksByRel, loadCatalog, loadCollections, loadItems, startOf } from "./stac/client";
import { colorRange, findFlightAssets, findTilesetAsset, timeSpan } from "./stac/pointcloud";
import type { Collection, Item, Loaded } from "./stac/types";
import { useAsync } from "./useAsync";
import { useGlobe } from "./useGlobe";
import { viewBbox, type Appearance } from "./viewer/scene";

type Mode = "explore" | "search";
const NO_ITEMS: Loaded<Item>[] = [];

export function App() {
  const [mode, setMode] = useState<Mode>("explore");
  const [catalogUrl, setCatalogUrl] = useState(config.defaultCatalog);
  const [collection, setCollection] = useState<Loaded<Collection>>();
  const [item, setItem] = useState<Loaded<Item>>();
  const [results, setResults] = useState<Item[]>([]);
  const [metadata, setMetadata] = useState<unknown>();
  const [following, setFollowing] = useState(false);

  // Catalog -> datasets (a URL may also point straight at a single collection)
  const opened = useAsync(catalogUrl, async (signal) => {
    const root = await loadCatalog(catalogUrl, signal);
    const collections = root.type === "Collection" ? [root] : await loadCollections(root, signal);
    return { root, collections };
  });

  // Dataset -> flights
  const flights = useAsync(collection?.selfHref, (signal) => loadItems(collection!, signal));
  const items = flights.data ?? NO_ITEMS;

  // Clicks on the globe come from Cesium, outside React; a ref gives them current state.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  const onPickFootprint = useCallback((id: string) => {
    const picked = itemsRef.current.find((i) => i.id === id);
    if (picked) setItem(picked);
  }, []);
  const { containerRef, globe } = useGlobe(onPickFootprint);

  // Footprints: a dataset's flights while choosing one, search results while searching
  const footprints = mode === "search" ? results : item ? NO_ITEMS : items;
  useEffect(() => {
    if (!globe) return;
    void globe.footprints.show(footprints);
    if (footprints.length) globe.footprints.flyTo(footprints);
  }, [globe, footprints]);

  // Flight -> point cloud (3D Tiles asset) and aircraft (CZML + glTF assets)
  const tilesetAsset = item && findTilesetAsset(item)?.[1];
  const range = useMemo(() => item && colorRange(item), [item]);
  const tileset = useAsync(globe && item && tilesetAsset ? item.id : undefined, async (signal) => {
    await globe!.cloud.load(tilesetAsset!.href, timeSpan(item!), range?.property, signal);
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

  const follow = (on: boolean) => {
    setFollowing(on);
    globe?.aircraft.follow(on);
  };
  const selectItem = (next: Loaded<Item> | undefined) => {
    follow(false);
    setItem(next);
  };
  const openCatalog = (url: string) => {
    selectItem(undefined);
    setCollection(undefined);
    setCatalogUrl(url);
  };

  const sourceCollection = collection && linksByRel(collection, "via")[0]?.href.split("/").pop();
  const itemDates: [string, string] | undefined = item ? [startOf(item).slice(0, 10), endOf(item).slice(0, 10)] : undefined;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-name">FCX Playground</span>
          <span className="brand-sub">Point clouds with STAC</span>
        </div>
        <nav className="modes" aria-label="Mode">
          <button type="button" aria-pressed={mode === "explore"} onClick={() => setMode("explore")}>
            Explore
          </button>
          <button type="button" aria-pressed={mode === "search"} onClick={() => setMode("search")}>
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
              loading={tileset.loading ? "Loading point cloud" : aircraft.loading ? "Loading aircraft track" : undefined}
              error={
                !tilesetAsset
                  ? "This item has no 3D Tiles asset to draw."
                  : (tileset.error && `Could not load the point cloud: ${tileset.error}`) ||
                    (aircraft.error && `Could not load the aircraft track: ${aircraft.error}`)
              }
              onBack={() => selectItem(undefined)}
              onShowMetadata={setMetadata}
            />
          ) : collection ? (
            <DatasetView
              collection={collection}
              items={items}
              loading={flights.loading}
              error={flights.error}
              onBack={() => setCollection(undefined)}
              onSelect={selectItem}
              onShowMetadata={setMetadata}
            />
          ) : (
            <>
              <CatalogHome
                catalog={opened.data?.root}
                collections={opened.data?.collections ?? []}
                catalogUrl={catalogUrl}
                onOpenCatalog={openCatalog}
                onSelect={setCollection}
                onShowMetadata={setMetadata}
              />
              <Notice
                loading={opened.loading ? "Opening catalog" : undefined}
                error={opened.error && `Could not open the catalog: ${opened.error}`}
              />
            </>
          )
        ) : (
          <SearchView
            key={`${sourceCollection}-${itemDates?.join()}`}
            apiRoot={config.stacApi}
            defaultCollection={sourceCollection}
            defaultDates={itemDates}
            getViewBbox={() => (globe ? viewBbox(globe.viewer) : undefined)}
            results={results}
            onResults={setResults}
            onShowMetadata={setMetadata}
          />
        )}
      </aside>

      <main className="map">
        <div className="globe" ref={containerRef} />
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
