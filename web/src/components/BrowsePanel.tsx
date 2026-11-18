import { useState, type FormEvent } from "react";

import { startOf } from "../stac/client";
import { formatCount } from "../stac/pointcloud";
import type { Catalog, Collection, Item, Loaded } from "../stac/types";
import { JsonButton, Section, formatDate } from "./common";

interface Props {
  catalogUrl: string;
  onLoadCatalog: (url: string) => void;
  catalog?: Loaded<Catalog | Collection>;
  collections: Loaded<Collection>[];
  collection?: Loaded<Collection>;
  onSelectCollection: (c: Loaded<Collection>) => void;
  items: Loaded<Item>[];
  item?: Loaded<Item>;
  onSelectItem: (i: Loaded<Item>) => void;
  onShowJson: (value: unknown) => void;
}

export function BrowsePanel(props: Props) {
  const [url, setUrl] = useState(props.catalogUrl);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    props.onLoadCatalog(url.trim());
  };

  return (
    <>
      <Section
        tag="Catalog"
        title={props.catalog?.title ?? "Open a STAC catalog"}
        actions={props.catalog && <JsonButton onClick={() => props.onShowJson(props.catalog)} />}
      >
        <form className="url-form" onSubmit={submit}>
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label="STAC catalog URL"
            placeholder="https://…/catalog.json"
          />
          <button type="submit">Open</button>
        </form>
        {props.catalog && <p className="muted">{props.catalog.description}</p>}
      </Section>

      {props.collections.length > 0 && (
        <Section tag="Collections" title="Datasets in this catalog">
          <ul className="list">
            {props.collections.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className={c.id === props.collection?.id ? "row selected" : "row"}
                  onClick={() => props.onSelectCollection(c)}
                >
                  <strong>{c.title ?? c.id}</strong>
                  <span className="muted">
                    {String((c.summaries?.["pc:type"] as string[] | undefined)?.[0] ?? "")} ·{" "}
                    {c.links.filter((l) => l.rel === "item").length} items
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {props.collection && (
        <Section
          tag="Items"
          title={`Flights (${props.items.length})`}
          actions={<JsonButton onClick={() => props.onShowJson(props.collection)} />}
        >
          <p className="muted small">{props.collection.description}</p>
          <p className="hint">Pick a flight below or click its footprint on the globe.</p>
          <ul className="list">
            {props.items.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  className={i.id === props.item?.id ? "row selected" : "row"}
                  onClick={() => props.onSelectItem(i)}
                >
                  <strong>{formatDate(startOf(i)).slice(0, 10)}</strong>
                  <span className="muted">{formatCount(i.properties["pc:count"])} points</span>
                </button>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
