"""Dataset definitions: which tilesets to catalog and how to describe them."""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path


@dataclass(frozen=True)
class CollectionConfig:
    id: str
    title: str
    description: str
    campaign: str
    platform: str
    instrument: str
    pc_type: str  # STAC pointcloud: lidar | eopc | radar | sonar | other
    color_property: str | None  # batch-table property to color by; None if RGB is baked in
    color_unit: str | None
    time_property: str | None  # batch-table property holding seconds since the tileset epoch
    heights_in_radians: bool
    source_collection: str | None  # CMR-STAC collection id of the archived source data
    tileset_url: str
    dates: tuple[date, ...]
    # Physically plausible values of color_property; anything outside is a fill value.
    valid_range: tuple[float, float] | None = None
    # Aircraft navigation as CZML (time-tagged position, roll, pitch, heading), by date.
    flight_tracks: dict[str, str] = field(default_factory=dict)
    # A glTF model of the aircraft, so viewers can fly it along the track.
    aircraft_model: str | None = None

    def tileset_href(self, day: date) -> str:
        return self.tileset_url.format(date=day)

    def flight_track_href(self, day: date) -> str | None:
        return self.flight_tracks.get(day.isoformat())


@dataclass(frozen=True)
class CatalogConfig:
    id: str
    title: str
    description: str
    cmr_stac: str
    collections: tuple[CollectionConfig, ...]


def load_config(path: str | Path) -> CatalogConfig:
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    collections = tuple(
        CollectionConfig(
            **{
                **c,
                "dates": tuple(date.fromisoformat(d) for d in c["dates"]),
                "valid_range": tuple(c["valid_range"]) if c.get("valid_range") else None,
            }
        )
        for c in raw["collections"]
    )
    return CatalogConfig(**raw["catalog"], cmr_stac=raw["cmr_stac"], collections=collections)
