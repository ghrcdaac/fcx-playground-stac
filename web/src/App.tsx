import { useCallback, useEffect, useRef, useState } from "react";

import { BrowsePanel } from "./components/BrowsePanel";
import { Status } from "./components/common";
import { ItemPanel } from "./components/ItemPanel";
import { JsonPanel } from "./components/JsonPanel";
import { SearchPanel } from "./components/SearchPanel";
import { config } from "./config";
import { endOf, linksByRel, loadCatalog, loadCollections, loadItems, startOf } from "./stac/client";
import { findTilesetAsset, timeSpan } from "./stac/pointcloud";
import type { Collection, Item, Loaded } from "./stac/types";
import { useAsync } from "./useAsync";
import { useGlobe } from "./useGlobe";
import { viewBbox, type StyleOptions } from "./viewer/scene";

type Tab = "browse" | "search";
const NO_ITEMS: Loaded<Item>[] = [];

export function App() {
  const [tab, setTab] = useState<Tab>("browse");
  const [catalogUrl, setCatalogUrl] = useState(config.defaultCatalog);
  const [collection, setCollection] = useState<Loaded<Collection>>();
  const [item, setItem] = useState<Loaded<Item>>();
  const [results, setResults] = useState<Item[]>([]);
  const [resultId, setResultId] = useState<string>();
  const [json, setJson] = useState<unknown>();

  // 1. Catalog -> its collections (a URL may also point straight at one collection)
  const opened = useAsync(catalogUrl, async (signal) => {
    const root = await loadCatalog(catalogUrl, signal);
    const collections = root.type === "Collection" ? [root] : await loadCollections(root, signal);
    return { root, collections };
  });

  // 2. Collection -> its items
  const loadedItems = useAsync(collection?.selfHref, (signal) => loadItems(collection!, signal));
  const items = loadedItems.data ?? NO_ITEMS;

  // Clicks on the globe arrive from Cesium, outside React; refs give them current state.
  const latest = useRef({ tab, items, results });
  useEffect(() => {
    latest.current = { tab, items, results };
  }, [tab, items, results]);
  const onPickFootprint = useCallback((id: string) => {
    const { tab, items, results } = latest.current;
    if (tab === "browse") {
      const picked = items.find((i) => i.id === id);
      if (picked) setItem(picked);
    } else {
      setResultId(id);
      setJson(results.find((i) => i.id === id));
    }
  }, []);
  const { containerRef, globe } = useGlobe(onPickFootprint);

  // 3. Footprints: catalog items while browsing, API results while searching
  const shown = tab === "browse" ? items : results;
  const selectedId = tab === "browse" ? item?.id : resultId;
  useEffect(() => {
    void globe?.footprints.show(shown, selectedId);
  }, [globe, shown, selectedId]);
  useEffect(() => {
    if (globe && shown.length && !selectedId) globe.footprints.flyTo(shown);
  }, [globe, shown, selectedId]);

  // 4. Item -> its 3D Tiles asset, drawn by Cesium
  const asset = item && findTilesetAsset(item);
  const tileset = useAsync(globe && asset ? `${item.id}|${asset[1].href}` : undefined, async (signal) => {
    await globe!.cloud.load(asset![1].href, timeSpan(item!), signal);
    return true;
  });
  useEffect(() => {
    if (globe && !item) globe.cloud.clear();
  }, [globe, item]);

  const onStyle = useCallback((style: Omit<StyleOptions, "showUntilSeconds">) => globe?.cloud.setStyle(style), [globe]);
  const onPlayback = useCallback((on: boolean) => globe?.cloud.setPlayback(on), [globe]);

  const selectCollection = (c: Loaded<Collection>) => {
    setItem(undefined);
    setCollection(c);
  };
  const openCatalog = (url: string) => {
    setItem(undefined);
    setCollection(undefined);
    setCatalogUrl(url);
  };

  const sourceCollection = collection && linksByRel(collection, "via")[0]?.href.split("/").pop();
  const itemDates: [string, string] | undefined = item ? [startOf(item).slice(0, 10), endOf(item).slice(0, 10)] : undefined;

  return (
    <div className="app">
      <aside className="sidebar">
        <header className="brand">
          <h1>STAC Point Cloud Viewer</h1>
          <p>Find 3D field campaign data with STAC, then explore it on the globe.</p>
        </header>
        <nav className="tabs" role="tablist">
          <button type="button" role="tab" aria-selected={tab === "browse"} onClick={() => setTab("browse")}>
            Browse catalog
          </button>
          <button type="button" role="tab" aria-selected={tab === "search"} onClick={() => setTab("search")}>
            Search STAC API
          </button>
        </nav>

        <div className="panel" hidden={tab !== "browse"}>
          <BrowsePanel
            catalogUrl={catalogUrl}
            onLoadCatalog={openCatalog}
            catalog={opened.data?.root}
            collections={opened.data?.collections ?? []}
            collection={collection}
            onSelectCollection={selectCollection}
            items={items}
            item={item}
            onSelectItem={setItem}
            onShowJson={setJson}
          />
          <Status
            loading={opened.loading ? "Opening catalog" : loadedItems.loading ? "Loading items" : undefined}
            error={
              opened.error ? `Could not open catalog: ${opened.error}` : loadedItems.error && `Could not load items: ${loadedItems.error}`
            }
          />
          {item && (
            <ItemPanel
              key={item.id}
              item={item}
              loading={tileset.loading ? "Loading point cloud" : undefined}
              error={!asset ? "No 3D Tiles asset to draw" : tileset.error && `Could not load the tileset: ${tileset.error}`}
              onPlayback={onPlayback}
              onStyle={onStyle}
              onShowJson={setJson}
            />
          )}
        </div>

        <div className="panel" hidden={tab !== "search"}>
          <SearchPanel
            key={`${sourceCollection}-${itemDates?.join()}`}
            apiRoot={config.stacApi}
            defaultCollection={sourceCollection}
            defaultDates={itemDates}
            getViewBbox={() => (globe ? viewBbox(globe.viewer) : undefined)}
            results={results}
            onResults={(r) => {
              setResults(r);
              setResultId(undefined);
            }}
            selectedId={resultId}
            onSelect={(r) => {
              setResultId(r.id);
              setJson(r);
            }}
            onShowJson={setJson}
          />
        </div>
      </aside>
      <main className="globe" ref={containerRef} />
      {json !== undefined && <JsonPanel value={json} onClose={() => setJson(undefined)} />}
    </div>
  );
}
