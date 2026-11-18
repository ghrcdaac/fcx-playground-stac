import { useState, type FormEvent } from "react";

import { clock, shortDate } from "../format";
import { searchItems, startOf } from "../stac/client";
import { findTilesetAsset } from "../stac/pointcloud";
import type { Item } from "../stac/types";
import { Notice } from "./ui";

interface Props {
  apiRoot: string;
  defaultCollection?: string;
  defaultDates?: [string, string];
  getViewBbox: () => [number, number, number, number] | undefined;
  results: Item[];
  onResults: (items: Item[]) => void;
  onShowMetadata: (value: unknown) => void;
}

/** Search a STAC API by collection, time, and the area on screen. */
export function SearchView(props: Props) {
  const [api, setApi] = useState(props.apiRoot);
  const [collection, setCollection] = useState(props.defaultCollection ?? "");
  const [from, setFrom] = useState(props.defaultDates?.[0] ?? "");
  const [to, setTo] = useState(props.defaultDates?.[1] ?? "");
  const [inView, setInView] = useState(true);
  const [state, setState] = useState<{ loading?: boolean; error?: string; matched?: number; url?: string }>({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState({ loading: true });
    try {
      const datetime = from || to ? `${from ? `${from}T00:00:00Z` : ".."}/${to ? `${to}T23:59:59Z` : ".."}` : undefined;
      const page = await searchItems(api, {
        collections: collection ? collection.split(",").map((c) => c.trim()) : undefined,
        bbox: inView ? props.getViewBbox() : undefined,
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
    <div className="view">
      <h2>Search an archive</h2>
      <p className="lead">
        A STAC API adds search to a catalog. Here we ask the data center&apos;s API for the original instrument files.
      </p>

      <form className="form" onSubmit={submit}>
        <label>
          <span>API address</span>
          <input type="url" value={api} onChange={(e) => setApi(e.target.value)} />
        </label>
        <label>
          <span>Collection</span>
          <input value={collection} onChange={(e) => setCollection(e.target.value)} placeholder="goesrpltcrs_1" />
        </label>
        <div className="form-row">
          <label>
            <span>From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            <span>To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={inView} onChange={(e) => setInView(e.target.checked)} />
          <span>Only the area on screen</span>
        </label>
        <button type="submit" className="primary" disabled={state.loading}>
          {state.loading ? "Searching…" : "Search"}
        </button>
      </form>

      <Notice
        loading={state.loading ? "Archive APIs can take 10 to 30 seconds" : undefined}
        error={state.error}
      />

      {state.url && (
        <>
          <div className="request">
            <span className="request-label">Request</span>
            <code>{decodeURIComponent(state.url)}</code>
          </div>
          <h3 className="results-title">
            {props.results.length} {props.results.length === 1 ? "result" : "results"}
            {state.matched !== undefined && state.matched > props.results.length && ` of ${state.matched}`}
          </h3>
          <ul className="rows">
            {props.results.map((item) => (
              <li key={item.id}>
                <button type="button" className="row" onClick={() => props.onShowMetadata(item)}>
                  <span className="row-title wrap">{item.id}</span>
                  <span className="row-meta">
                    {shortDate(startOf(item))}, {clock(startOf(item))} UTC
                    <span className="pill">{findTilesetAsset(item) ? "Ready for 3D" : "Archive file"}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {props.results.length > 0 && !props.results.some((i) => findTilesetAsset(i)) && (
            <p className="muted small">
              These are raw instrument files. They need downloading and converting before a 3D viewer can draw them,
              which is why the visualization catalog links back to them.
            </p>
          )}
        </>
      )}
    </div>
  );
}
