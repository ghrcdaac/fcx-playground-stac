"""Summarize a 3D Tiles tileset.json into the facts a STAC Item needs.

From the tileset we derive: where the data is (bounding box and a footprint made
of the leaf tiles' regions), when it is (the tiles' "availability" intervals),
and which tiles hold the full-resolution points (the leaves).
"""

from __future__ import annotations

import math
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urljoin


@dataclass(frozen=True)
class Region:
    """A 3D Tiles bounding region in degrees and meters."""

    west: float
    south: float
    east: float
    north: float
    min_height: float
    max_height: float

    @classmethod
    def from_tileset(cls, region: list[float], heights_in_radians: bool = False) -> Region:
        west, south, east, north, low, high = region
        if heights_in_radians:
            # The original FCX tiler multiplied heights by pi/180 by mistake.
            low, high = math.degrees(low), math.degrees(high)
        return cls(
            math.degrees(west),
            math.degrees(south),
            math.degrees(east),
            math.degrees(north),
            low,
            high,
        )

    @property
    def bbox(self) -> list[float]:
        return [self.west, self.south, self.east, self.north]

    def polygon(self) -> list[list[list[float]]]:
        w, s, e, n = self.bbox
        return [[[w, s], [e, s], [e, n], [w, n], [w, s]]]


@dataclass(frozen=True)
class TilesetSummary:
    href: str
    region: Region
    start: datetime | None
    end: datetime | None
    epoch: datetime | None
    leaf_hrefs: list[str]
    leaf_regions: list[Region]
    tile_count: int
    asset_type: str | None

    def footprint(self) -> dict:
        """GeoJSON MultiPolygon of leaf-tile regions: traces the flight, not just its box."""
        regions = self.leaf_regions or [self.region]
        return {"type": "MultiPolygon", "coordinates": [r.polygon() for r in regions]}


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00")).astimezone(UTC)


def resolve(base: str, uri: str) -> str:
    """Resolve a tile's relative content URI against the tileset's URL or file path."""
    if base.startswith(("http://", "https://")):
        return urljoin(base, uri)
    return str(Path(base).parent / uri)


def _walk(tile: dict) -> Iterator[dict]:
    yield tile
    for child in tile.get("children", []):
        yield from _walk(child)


def summarize(tileset: dict, href: str, heights_in_radians: bool = False) -> TilesetSummary:
    root = tileset["root"]
    region = Region.from_tileset(root["boundingVolume"]["region"], heights_in_radians)

    starts, ends, leaf_hrefs, leaf_regions = [], [], [], []
    tiles = list(_walk(root))
    for tile in tiles:
        if availability := tile.get("availability"):
            start, end = availability.split("/")
            starts.append(parse_time(start))
            ends.append(parse_time(end))
        content = tile.get("content")
        if content and not tile.get("children"):
            uri = content.get("uri") or content.get("url")  # "url" is the pre-1.0 name
            leaf_hrefs.append(resolve(href, uri))
            if bv := tile.get("boundingVolume", {}).get("region"):
                leaf_regions.append(Region.from_tileset(bv, heights_in_radians))

    epoch = tileset.get("properties", {}).get("epoch")
    return TilesetSummary(
        href=href,
        region=region,
        start=min(starts) if starts else None,
        end=max(ends) if ends else None,
        epoch=parse_time(epoch) if epoch else None,
        leaf_hrefs=leaf_hrefs,
        leaf_regions=leaf_regions,
        tile_count=len(tiles),
        asset_type=tileset.get("asset", {}).get("type"),
    )
