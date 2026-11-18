import { useState, type FormEvent } from "react";

import { shortDate } from "../format";
import type { Catalog, Collection, Loaded } from "../stac/types";

interface Props {
  catalog?: Loaded<Catalog | Collection>;
  collections: Loaded<Collection>[];
  catalogUrl: string;
  onOpenCatalog: (url: string) => void;
  onSelect: (c: Loaded<Collection>) => void;
  onShowMetadata: (value: unknown) => void;
}

/** First level: the datasets (STAC Collections) in a catalog. */
export function CatalogHome({ catalog, collections, catalogUrl, onOpenCatalog, onSelect, onShowMetadata }: Props) {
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

      <ul className="rows">
        {collections.map((c) => {
          const [start, end] = c.extent.temporal.interval[0] ?? [];
          const flights = c.links.filter((l) => l.rel === "item").length;
          return (
            <li key={c.id}>
              <button type="button" className="row" onClick={() => onSelect(c)}>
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
