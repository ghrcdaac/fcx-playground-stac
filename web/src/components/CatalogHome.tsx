import { useState, type FormEvent } from "react";

import { shortDate } from "../format";
import type { Catalog, Collection, Loaded } from "../stac/types";

interface Props {
  catalog?: Loaded<Catalog | Collection>;
  collections: Loaded<Collection>[];
  catalogUrl: string;
  onOpenCatalog: (url: string) => void;
  onSelect: (c: Loaded<Collection>) => void;
  hoveredId?: string;
  onHover: (id: string | undefined) => void;
  onShowMetadata: (value: unknown) => void;
}

/** First level: the datasets (STAC Collections) in a catalog. Rows and map areas highlight each other. */
export function CatalogHome(props: Props) {
  const { catalog, collections, catalogUrl, onOpenCatalog, onSelect, onShowMetadata } = props;
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(catalogUrl);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setEditing(false);
    onOpenCatalog(url.trim());
  };

  return (
    <div className="view">
      <h2>{catalog?.title ?? "Catalog"}</h2>
      {catalog && <p className="lead">{catalog.description}</p>}

      {collections.length > 0 && <p className="hint">Pick a dataset, or click its area on the map.</p>}
      <ul className="rows">
        {collections.map((c) => {
          const [start, end] = c.extent.temporal.interval[0] ?? [];
          const flights = c.links.filter((l) => l.rel === "item").length;
          return (
            <li key={c.id}>
              <button
                type="button"
                className={c.id === props.hoveredId ? "row hot" : "row"}
                onClick={() => onSelect(c)}
                onMouseEnter={() => props.onHover(c.id)}
                onMouseLeave={() => props.onHover(undefined)}
                onFocus={() => props.onHover(c.id)}
                onBlur={() => props.onHover(undefined)}
              >
                <span className="row-title">{c.title ?? c.id}</span>
                <span className="row-meta">
                  {flights} {flights === 1 ? "flight" : "flights"}
                  {start && end && `, ${shortDate(start)} to ${shortDate(end)}`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      <footer className="view-footer">
        {editing ? (
          <form className="inline-form" onSubmit={submit}>
            <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} aria-label="Catalog URL" autoFocus />
            <button type="submit" className="primary">
              Open
            </button>
          </form>
        ) : (
          <>
            <button type="button" className="text" onClick={() => setEditing(true)}>
              Open another catalog
            </button>
            {catalog && (
              <button type="button" className="text" onClick={() => onShowMetadata(catalog)}>
                View metadata
              </button>
            )}
          </>
        )}
      </footer>
    </div>
  );
}
