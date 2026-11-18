from __future__ import annotations

import json
from datetime import UTC, date, datetime

import numpy as np
import pytest

from fcxstac import pnts
from fcxstac.build import build_item, measure
from fcxstac.cmr import SourceGranule
from fcxstac.config import CollectionConfig, load_config
from fcxstac.reader import LocalReader
from fcxstac.stats import RunningStats
from fcxstac.tileset import summarize


def load_summary(tileset_dir):
    href = str(tileset_dir / "tileset.json")
    return summarize(json.loads((tileset_dir / "tileset.json").read_text()), href, True)


def test_pnts_header_and_property(tileset_dir):
    reader = LocalReader()
    info = pnts.read_info(reader, str(tileset_dir / "0_1.pnts"))
    assert info.points == 50
    assert set(info.properties) == {"value", "time"}
    times = pnts.read_property(reader, info, "time")
    np.testing.assert_array_equal(times, np.arange(50, dtype="<f4"))


def test_pnts_rejects_other_files(tmp_path):
    path = tmp_path / "x.pnts"
    path.write_bytes(b"b3dm" + bytes(24))
    with pytest.raises(ValueError, match="not a .pnts tile"):
        pnts.read_info(LocalReader(), str(path))


def test_summary_finds_leaves_time_and_true_heights(tileset_dir):
    s = load_summary(tileset_dir)
    assert [h.rsplit("/", 1)[-1].rsplit("\\", 1)[-1] for h in s.leaf_hrefs] == [
        "0_1.pnts",
        "1_1.pnts",
    ]
    assert s.start == datetime(2017, 5, 17, 2, tzinfo=UTC)
    assert s.end == datetime(2017, 5, 17, 3, 30, tzinfo=UTC)
    assert s.region.max_height == pytest.approx(18000.0)
    assert s.region.bbox == pytest.approx([-100.0, 35.0, -98.0, 36.0])
    assert len(s.footprint()["coordinates"]) == 2


def test_running_stats_match_numpy():
    rng = np.random.default_rng(1)
    chunks = [rng.normal(size=n) for n in (10, 1000, 37)]
    stats = RunningStats()
    for c in chunks:
        stats.update(c)
    everything = np.concatenate(chunks)
    assert stats.count == everything.size
    assert stats.mean == pytest.approx(everything.mean())
    assert stats.stddev == pytest.approx(everything.std())
    assert stats.minimum == everything.min()


def test_running_stats_ignore_nan():
    stats = RunningStats()
    stats.update(np.array([1.0, np.nan, 3.0]))
    assert stats.count == 2
    assert stats.mean == 2.0


def config() -> CollectionConfig:
    return CollectionConfig(
        id="test-crs",
        title="Test",
        description="Test collection",
        campaign="TEST",
        platform="ER-2",
        instrument="CRS",
        pc_type="radar",
        color_property="value",
        color_unit="dBZ",
        time_property="time",
        heights_in_radians=True,
        source_collection="src_1",
        tileset_url="{date:%Y%m%d}/tileset.json",
        dates=(date(2017, 5, 17),),
        flight_tracks={"2017-05-17": "https://example.com/track.czml"},
        aircraft_model="https://example.com/er2.gltf",
    )


def test_build_item_is_valid_stac(tileset_dir):
    summary = load_summary(tileset_dir)
    facts = measure(summary, LocalReader(), ["value"], workers=2)
    source = SourceGranule("granule.nc", "https://example.com/stac/items/granule")
    item = build_item(config(), date(2017, 5, 17), facts, [source])

    assert item.id == "test-crs-20170517"
    assert item.properties["pc:count"] == 110
    assert item.properties["pc:type"] == "radar"
    assert {s["name"] for s in item.properties["pc:schemas"]} >= {"X", "Y", "Z", "value", "time"}
    stat = item.properties["pc:statistics"][0]
    assert stat["name"] == "value" and stat["count"] == 110
    assert len(item.bbox) == 6 and item.bbox[5] == pytest.approx(18000.0)
    assert item.assets["tileset"].roles == ["visual"]
    assert item.assets["flight_track"].extra_fields["fcx:format"] == "czml"
    assert item.assets["aircraft_model"].media_type == "model/gltf+json"
    assert [lk.title for lk in item.links if lk.rel == "derived_from"] == ["granule.nc"]
    item.validate()


def test_shipped_config_loads():
    from pathlib import Path

    cfg = load_config(Path(__file__).parents[1] / "datasets.json")
    assert {c.id for c in cfg.collections} == {
        "olympex-crs",
        "olympex-cpl",
        "goesrplt-crs",
        "goesrplt-cpl",
    }
    crs = next(c for c in cfg.collections if c.id == "olympex-crs")
    assert crs.tileset_href(date(2015, 11, 10)).endswith("/crs/20151110/tileset.json")


def test_valid_range_excludes_fill_values(tileset_dir):
    summary = load_summary(tileset_dir)
    facts = measure(summary, LocalReader(), ["value"], valid_range=(9.0, 11.0), workers=2)
    stat = facts.statistics[0]
    assert stat.minimum >= 9.0 and stat.maximum <= 11.0
    assert stat.count < 110
