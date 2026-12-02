import { useState, type FormEvent } from "react";

import { clock, shortDate } from "../format";
import { endOf, searchItems, startOf } from "../stac/client";
import { findTilesetAsset } from "../stac/pointcloud";
import type { Item } from "../stac/types";
import { Notice } from "./ui";

/** A catalog flight that was made from an archive file (found through its derived_from link). */
export interface VizMatch {
  collectionId: string;
  itemId: string;
  title: string;
}

interface Props {
  apiRoot: string;
  defaultCollection?: string;
  defaultDates?: [string, string];
  getViewBbox: () => [number, number, number, number] | undefined;
  results: Item[];
  onResults: (items: Item[]) => void;
  selectedId?: string;
  hoveredId?: string;
  onHover: (id: string | undefined) => void;
  onSelect: (item: Item) => void;
  vizIndex?: Map<string, VizMatch>;
  onOpenIn3D: (match: VizMatch) => void;
  onShowMetadata: (value: unknown) => void;
}

const EXAMPLE = { collection: "goesrpltcrs_1", from: "2017-05-17", to: "2017-05-17" };

const spanMs = (item: Item) => new Date(endOf(item) || startOf(item)).getTime() - new Date(startOf(item)).getTime();

/** Files covering just the searched days come before long records that merely overlap them. */
export function sortBySpan(items: Item[]): Item[] {
  return [...items].sort((a, b) => spanMs(a) - spanMs(b));
}

/** "Dec 3, 2015, 14:28 to 14:58 UTC" for a file within one day; "Jan 1, 1978 to Dec 31, 2026" otherwise. */
export function timeSpanLabel(item: Item): string {
  const start = startOf(item);
  const end = endOf(item);
  if (!start) return "No date";
  if (!end || end === start) return `${shortDate(start)}, ${clock(start)} UTC`;
  if (shortDate(start) === shortDate(end)) return `${shortDate(start)}, ${clock(start)} to ${clock(end)} UTC`;
  return `${shortDate(start)} to ${shortDate(end)}`;
}
const selfHref = (item: Item) => item.links.find((l) => l.rel === "self")?.href;

/** Search a STAC API by collection, time, and the area on screen. */
export function SearchView(props: Props) {
  const [api, setApi] = useState(props.apiRoot);
  const [collection, setCollection] = useState(props.defaultCollection ?? "");
  const [from, setFrom] = useState(props.defaultDates?.[0] ?? "");
  const [to, setTo] = useState(props.defaultDates?.[1] ?? "");
  const [inView, setInView] = useState(!!props.defaultCollection);
  const [state, setState] = useState<{ loading?: boolean; error?: string; matched?: number; url?: string }>({});

  const useExample = () => {
    setCollection(EXAMPLE.collection);
    setFrom(EXAMPLE.from);
    setTo(EXAMPLE.to);
    setInView(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (from && to && from > to) {
      setState({ error: "The From date is after the To date." });
      return;
    }
    setState({ loading: true });
    try {
      const datetime = from || to ? `${from ? `${from}T00:00:00Z` : ".."}/${to ? `${to}T23:59:59Z` : ".."}` : undefined;
      const page = await searchItems(api, {
        collections: collection ? collection.split(",").map((c) => c.trim()).filter(Boolean) : undefined,
        bbox: inView ? props.getViewBbox() : undefined,
        datetime,
        limit: 50,
      });
      props.onResults(page.features);
      setState({ matched: page.numberMatched, url: page.selfHref });
    } catch (err) {
      props.onResults([]);
      setState({ error: `Search failed: ${(err as Error).message}. Archive APIs are sometimes busy; try again.` });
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
          <input type="url" value={api} onChange={(e) => setApi(e.target.value)} required />
        </label>
        <label>
          <span>Collection</span>
          <input value={collection} onChange={(e) => setCollection(e.target.value)} placeholder="Any collection" />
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
        <div className="form-actions">
          <button type="submit" className="primary" disabled={state.loading}>
            {state.loading ? "Searching…" : "Search"}
          </button>
          {!collection && !from && (
            <button type="button" className="text" onClick={useExample}>
              Try an example
            </button>
          )}
        </div>
      </form>

      <Notice loading={state.loading ? "Archive APIs can take 10 to 30 seconds" : undefined} error={state.error} />

      {state.url && !state.loading && (
        <>
          <div className="request">
            <span className="request-label">Request sent</span>
            <code>{decodeURIComponent(state.url)}</code>
          </div>
          <h3 className="results-title">
            {props.results.length} {props.results.length === 1 ? "result" : "results"}
            {state.matched !== undefined && state.matched > props.results.length && ` of ${state.matched}`}
          </h3>
          {props.results.length === 0 && (
            <p className="muted">Nothing matched. Try a wider date range, or untick “Only the area on screen”.</p>
          )}
          {props.results.length > 0 && (
            <p className="hint">
              Every file whose time span overlaps your dates, shortest spans first. Long records, such as a
              1978–2026 climate series, match too.
            </p>
          )}
          <ul className="rows">
            {sortBySpan(props.results).map((item) => {
              const href = selfHref(item);
              const match = href ? props.vizIndex?.get(href) : undefined;
              const hot = item.id === props.hoveredId || item.id === props.selectedId;
              return (
                <li key={item.id} className={hot ? "hot" : undefined}>
                  <button
                    type="button"
                    className="row"
                    onClick={() => props.onSelect(item)}
                    onMouseEnter={() => props.onHover(item.id)}
                    onMouseLeave={() => props.onHover(undefined)}
                  >
                    <span className="row-title wrap">{item.id}</span>
                    <span className="row-meta">
                      {timeSpanLabel(item)}
                      <span className="pill">{findTilesetAsset(item) ? "Ready for 3D" : "Archive file"}</span>
                    </span>
                    {item.collection && <span className="row-meta">Collection {item.collection}</span>}
                  </button>
                  <div className="row-actions">
                    {match && (
                      <button
                        type="button"
                        className="secondary small-btn"
                        onClick={() => props.onOpenIn3D(match)}
                        title={`Open "${match.title}", the 3D point cloud made from this file`}
                      >
                        Open in 3D
                      </button>
                    )}
                    <button type="button" className="text" onClick={() => props.onShowMetadata(item)}>
                      Metadata
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {props.results.length > 0 && (
            <p className="muted small">
              These are raw instrument files. A 3D viewer can&apos;t draw them directly; “Open in 3D” appears when our
              catalog has a point cloud made from the file (its <code>derived_from</code> link).
            </p>
          )}
        </>
      )}
    </div>
  );
}
