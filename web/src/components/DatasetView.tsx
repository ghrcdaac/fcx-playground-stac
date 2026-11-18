import { compact, duration, shortDate, time } from "../format";
import { endOf, startOf } from "../stac/client";
import { findFlightAssets } from "../stac/pointcloud";
import type { Collection, Item, Loaded } from "../stac/types";
import { BackButton, Notice } from "./ui";

interface Props {
  collection: Loaded<Collection>;
  items: Loaded<Item>[];
  loading: boolean;
  error?: string;
  onBack: () => void;
  onSelect: (item: Loaded<Item>) => void;
  onShowMetadata: (value: unknown) => void;
}

/** Second level: the flights (STAC Items) in one dataset. */
export function DatasetView({ collection, items, loading, error, onBack, onSelect, onShowMetadata }: Props) {
  return (
    <div className="view">
      <BackButton label="All datasets" onClick={onBack} />
      <h2>{collection.title ?? collection.id}</h2>
      <p className="lead">{collection.description}</p>

      <Notice loading={loading ? "Loading flights" : undefined} error={error && `Could not load flights: ${error}`} />
      <ul className="rows">
        {items.map((item) => (
          <li key={item.id}>
            <button type="button" className="row" onClick={() => onSelect(item)}>
              <span className="row-title">
                {shortDate(startOf(item))}
                {findFlightAssets(item).track && (
                  <span className="pill" title="Aircraft track available">
                    ER-2 track
                  </span>
                )}
              </span>
              <span className="row-meta">
                {time(startOf(item))} UTC, {duration(startOf(item), endOf(item))}, {compact(item.properties["pc:count"])} points
              </span>
            </button>
          </li>
        ))}
      </ul>

      <footer className="view-footer">
        <button type="button" className="text" onClick={() => onShowMetadata(collection)}>
          View metadata
        </button>
      </footer>
    </div>
  );
}
