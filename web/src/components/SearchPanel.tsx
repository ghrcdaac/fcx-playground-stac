import { useState, type FormEvent } from "react";

import { searchItems, startOf } from "../stac/client";
import { findTilesetAsset } from "../stac/pointcloud";
import type { Item } from "../stac/types";
import { JsonButton, Section, Status, formatDate } from "./common";

interface Props {
  apiRoot: string;
  defaultCollection?: string;
  defaultDates?: [string, string];
  getViewBbox: () => [number, number, number, number] | undefined;
  results: Item[];
  onResults: (items: Item[]) => void;
  selectedId?: string;
  onSelect: (item: Item) => void;
  onShowJson: (value: unknown) => void;
}

/** Search a STAC API by collection, time and the area currently on screen. */
export function SearchPanel(props: Props) {
  const [api, setApi] = useState(props.apiRoot);
  const [collection, setCollection] = useState(props.defaultCollection ?? "");
  const [from, setFrom] = useState(props.defaultDates?.[0] ?? "");
  const [to, setTo] = useState(props.defaultDates?.[1] ?? "");
  const [useView, setUseView] = useState(true);
  const [state, setState] = useState<{ loading?: string; error?: string; matched?: number; url?: string }>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState({ loading: "Searching (archive APIs can take 10–30 seconds)" });
    try {
      const bbox = useView ? props.getViewBbox() : undefined;
      const datetime = from || to ? `${from ? `${from}T00:00:00Z` : ".."}/${to ? `${to}T23:59:59Z` : ".."}` : undefined;
      const page = await searchItems(api, {
        collections: collection ? collection.split(",").map((c) => c.trim()) : undefined,
        bbox,
        datetime,
        limit: 50,
      });
      props.onResults(page.features);
      setState({ matched: page.numberMatched, url: page.selfHref });
    } catch (err) {
      props.onResults([]);
      setState({ error: `Search failed: ${(err as Error).message}` });
    }
  };

  return (
    <>
      <Section tag="STAC API" title="Search an archive">
        <p className="small muted">
          A static catalog is a set of linked files. A STAC API adds <code>/search</code>: filter by collection, time
          and area.
        </p>
        <form className="search-form" onSubmit={submit}>
          <label>
            API root
            <input type="url" value={api} onChange={(e) => setApi(e.target.value)} />
          </label>
          <label>
            Collection id(s)
            <input value={collection} onChange={(e) => setCollection(e.target.value)} placeholder="e.g. goesrpltcrs_1" />
          </label>
          <div className="dates">
            <label>
              From
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              To
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </div>
          <label className="toggle">
            <input type="checkbox" checked={useView} onChange={(e) => setUseView(e.target.checked)} />
            Only the area on screen (bbox)
          </label>
          <button type="submit" disabled={!!state.loading}>
            Search
          </button>
        </form>
        <Status loading={state.loading} error={state.error} />
        {state.url && (
          <p className="small muted break">
            <code>GET {decodeURIComponent(state.url)}</code>
          </p>
        )}
      </Section>

      {state.url && (
        <Section tag="Results" title={`${props.results.length} items${state.matched !== undefined ? ` of ${state.matched}` : ""}`}>
          <ul className="list">
            {props.results.map((item) => {
              const drawable = !!findTilesetAsset(item);
              return (
                <li key={item.id}>
                  <div className={item.id === props.selectedId ? "row selected" : "row"}>
                    <button type="button" className="link left" onClick={() => props.onSelect(item)}>
                      <strong className="break">{item.id}</strong>
                    </button>
                    <span className="muted small">{formatDate(startOf(item))}</span>
                    <span className="row-actions">
                      <span className={drawable ? "badge ok" : "badge"}>{drawable ? "3D ready" : "archive file"}</span>
                      <JsonButton onClick={() => props.onShowJson(item)} />
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          {props.results.length > 0 && !props.results.some((i) => findTilesetAsset(i)) && (
            <p className="hint">
              These are the original instrument files (NetCDF). They need downloading and converting before a 3D viewer
              can draw them. That is why we publish a separate visualization catalog that links back to them.
            </p>
          )}
        </Section>
      )}
    </>
  );
}
