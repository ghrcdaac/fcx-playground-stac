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
  hoveredId?: string;
  onHover: (itemId: string | undefined) => void;
  onBack: () => void;
  onSelect: (item: Loaded<Item>) => void;
  onShowMetadata: (value: unknown) => void;
}

/** Second level: the flights (STAC Items) in one dataset. Rows and map footprints highlight each other. */
export function DatasetView(props: Props) {
  const { collection, items } = props;
  return (
    <div className="view">
      <BackButton label="All datasets" onClick={props.onBack} />
      <h2>{collection.title ?? collection.id}</h2>
      <p className="lead">{collection.description}</p>

      <Notice loading={props.loading ? "Loading flights" : undefined} error={props.error} />
      {items.length > 0 && <p className="hint">Pick a flight, or click its outline on the map.</p>}
      <ul className="rows">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={item.id === props.hoveredId ? "row hot" : "row"}
              onClick={() => props.onSelect(item)}
              onMouseEnter={() => props.onHover(item.id)}
              onMouseLeave={() => props.onHover(undefined)}
              onFocus={() => props.onHover(item.id)}
              onBlur={() => props.onHover(undefined)}
            >
              <span className="row-title">
                {shortDate(startOf(item))}
                {findFlightAssets(item).track && (
                  <span className="pill" title="This flight includes the aircraft's track, so you can replay it">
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
        <button type="button" className="text" onClick={() => props.onShowMetadata(collection)}>
          View metadata
        </button>
      </footer>
    </div>
  );
}
