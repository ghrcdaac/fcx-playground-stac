"""Turn tilesets into a static STAC catalog: Catalog -> Collections -> Items -> Assets."""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date
from pathlib import Path

import numpy as np
import pystac
from pystac.extensions.pointcloud import PointcloudExtension, Schema, Statistic

from . import pnts
from .cmr import SourceGranule, StacApi
from .config import CatalogConfig, CollectionConfig
from .reader import ByteReader, reader_for
from .stats import RunningStats
from .tileset import TilesetSummary, summarize

log = logging.getLogger(__name__)

FCX = "fcx"  # namespace for the few fields no STAC extension covers yet
TILESET_ASSET = "tileset"
TRACK_ASSET = "flight_track"
MODEL_ASSET = "aircraft_model"


@dataclass(frozen=True)
class PointCloudFacts:
    """Everything we measured about one tileset."""

    summary: TilesetSummary
    count: int
    schemas: list[Schema]
    statistics: list[Statistic]


def measure(
    summary: TilesetSummary,
    reader: ByteReader,
    stat_properties: list[str],
    valid_range: tuple[float, float] | None = None,
    workers: int = 8,
) -> PointCloudFacts:
    """Read leaf-tile headers (point counts, attribute schema) and optional value statistics."""
    with ThreadPoolExecutor(max_workers=workers) as pool:
        infos = list(pool.map(lambda href: pnts.read_info(reader, href), summary.leaf_hrefs))
    if not infos:
        raise ValueError(f"{summary.href} has no point-cloud leaf tiles")

    running = {name: RunningStats() for name in stat_properties}

    def read_values(info: pnts.PntsInfo) -> dict[str, np.ndarray]:
        return {name: pnts.read_property(reader, info, name) for name in running}

    with ThreadPoolExecutor(max_workers=workers) as pool:
        for values in pool.map(read_values, infos):
            for name, array in values.items():
                if valid_range:
                    array = array[(array >= valid_range[0]) & (array <= valid_range[1])]
                running[name].update(array)

    statistics = [
        Statistic(
            {
                "name": name,
                "count": s.count,
                "minimum": round(s.minimum, 4),
                "maximum": round(s.maximum, 4),
                "average": round(s.mean, 4),
                "stddev": round(s.stddev, 4),
                "variance": round(s.variance, 4),
            }
        )
        for name, s in running.items()
        if s.count
    ]
    return PointCloudFacts(summary, sum(i.points for i in infos), schemas_for(infos[0]), statistics)


def schemas_for(info: pnts.PntsInfo) -> list[Schema]:
    """Describe per-point attributes in STAC pointcloud terms: name, size in bytes, type."""
    ft = info.feature_table
    size, kind = (2, "unsigned") if "POSITION_QUANTIZED" in ft else (4, "floating")
    fields = [(axis, size, kind) for axis in ("X", "Y", "Z")]
    if "RGBA" in ft:
        fields += [(c, 1, "unsigned") for c in ("Red", "Green", "Blue", "Alpha")]
    elif "RGB" in ft:
        fields += [(c, 1, "unsigned") for c in ("Red", "Green", "Blue")]
    fields += [
        (p.name, p.dtype.itemsize * p.components, pnts.COMPONENT_TYPES[p.component_type][1])
        for p in info.properties.values()
    ]
    return [Schema({"name": n, "size": s, "type": t}) for n, s, t in fields]


def build_item(
    cfg: CollectionConfig, day: date, facts: PointCloudFacts, sources: list[SourceGranule]
) -> pystac.Item:
    s = facts.summary
    r = s.region
    item = pystac.Item(
        id=f"{cfg.id}-{day:%Y%m%d}",
        geometry=s.footprint(),
        # A 3D bbox: [west, south, min height (m), east, north, max height (m)]
        bbox=[r.west, r.south, round(r.min_height, 1), r.east, r.north, round(r.max_height, 1)],
        datetime=None,
        start_datetime=s.start,
        end_datetime=s.end,
        properties={
            "title": f"{cfg.campaign} {cfg.instrument} {day:%Y-%m-%d}",
            "platform": cfg.platform,
            "instruments": [cfg.instrument],
            f"{FCX}:campaign": cfg.campaign,
            f"{FCX}:color_property": cfg.color_property,
            f"{FCX}:color_unit": cfg.color_unit,
            f"{FCX}:time_property": cfg.time_property,
            f"{FCX}:epoch": s.epoch.strftime("%Y-%m-%dT%H:%M:%SZ") if s.epoch else None,
        },
    )
    PointcloudExtension.ext(item, add_if_missing=True).apply(
        count=facts.count,
        type=cfg.pc_type,
        encoding="3d-tiles-pnts",
        schemas=facts.schemas,
        statistics=facts.statistics or None,
    )
    item.add_asset(
        TILESET_ASSET,
        pystac.Asset(
            href=s.href,
            media_type=pystac.MediaType.JSON,
            roles=["visual"],
            title="3D Tiles tileset (open in CesiumJS)",
            extra_fields={f"{FCX}:format": "3d-tiles", f"{FCX}:tile_count": s.tile_count},
        ),
    )
    if track := cfg.flight_track_href(day):
        item.add_asset(
            TRACK_ASSET,
            pystac.Asset(
                href=track,
                media_type=pystac.MediaType.JSON,
                roles=["visual"],
                title=f"{cfg.platform} flight track (CZML)",
                description="Time-tagged aircraft position, roll, pitch and heading.",
                extra_fields={f"{FCX}:format": "czml"},
            ),
        )
        if cfg.aircraft_model:
            item.add_asset(
                MODEL_ASSET,
                pystac.Asset(
                    href=cfg.aircraft_model,
                    media_type="model/gltf+json",
                    roles=["visual"],
                    title=f"{cfg.platform} aircraft model (glTF)",
                ),
            )
    for granule in sources:
        item.add_link(
            pystac.Link("derived_from", granule.href, pystac.MediaType.GEOJSON, title=granule.id)
        )
    return item


def build_collection(
    cfg: CollectionConfig, items: list[pystac.Item], api: StacApi
) -> pystac.Collection:
    boxes = np.array([i.bbox for i in items])
    bbox = [*boxes[:, :3].min(axis=0).tolist(), *boxes[:, 3:].max(axis=0).tolist()]
    start = min(i.common_metadata.start_datetime for i in items)
    end = max(i.common_metadata.end_datetime for i in items)
    collection = pystac.Collection(
        id=cfg.id,
        title=cfg.title,
        description=cfg.description,
        license="CC0-1.0",
        keywords=[cfg.campaign, cfg.instrument, cfg.pc_type, "point cloud", "3D Tiles"],
        extent=pystac.Extent(pystac.SpatialExtent([bbox]), pystac.TemporalExtent([[start, end]])),
        summaries=pystac.Summaries(
            {"platform": [cfg.platform], "instruments": [cfg.instrument], "pc:type": [cfg.pc_type]}
        ),
    )
    if cfg.source_collection:
        collection.add_link(
            pystac.Link(
                "via",
                api.collection_href(cfg.source_collection),
                pystac.MediaType.JSON,
                title="Archived source collection (STAC API)",
            )
        )
    collection.add_items(items)
    return collection


def build_items(
    cfg: CollectionConfig, api: StacApi, with_statistics: bool = True
) -> list[pystac.Item]:
    items = []
    for day in cfg.dates:
        href = cfg.tileset_href(day)
        reader = reader_for(href)
        log.info("Reading %s", href)
        summary = summarize(reader.read_json(href), href, cfg.heights_in_radians)
        stat_props = [cfg.color_property] if with_statistics and cfg.color_property else []
        facts = measure(summary, reader, stat_props, cfg.valid_range)
        sources: list[SourceGranule] = []
        if cfg.source_collection and summary.start and summary.end:
            sources = api.find_granules(cfg.source_collection, summary.start, summary.end)
            if not sources:
                log.warning("No source granules linked for %s %s", cfg.id, day)
        items.append(build_item(cfg, day, facts, sources))
    return items


def build_catalog(
    config: CatalogConfig, out_dir: str | Path, with_statistics: bool = True
) -> pystac.Catalog:
    if Path(out_dir).suffix:
        # pystac would treat "name.ext" as the catalog file and write into its parent.
        raise ValueError(f"Output folder name must not contain a dot: {out_dir}")
    api = StacApi(config.cmr_stac)
    catalog = pystac.Catalog(id=config.id, title=config.title, description=config.description)
    for cfg in config.collections:
        catalog.add_child(build_collection(cfg, build_items(cfg, api, with_statistics), api))
    catalog.normalize_hrefs(str(out_dir))
    catalog.validate_all()
    catalog.save(catalog_type=pystac.CatalogType.SELF_CONTAINED)
    return catalog
