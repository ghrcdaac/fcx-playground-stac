"""Builds a tiny, synthetic 3D Tiles point cloud on disk so tests never touch the network."""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path

import numpy as np
import pytest

EPOCH = "2017-05-17T02:00:00Z"


def write_pnts(path: Path, values: np.ndarray, times: np.ndarray, rgba: bool = False) -> None:
    n = len(values)
    positions = np.zeros((n, 3), dtype="<u2").tobytes()
    feature_table = {
        "POINTS_LENGTH": n,
        "POSITION_QUANTIZED": {"byteOffset": 0},
        "QUANTIZED_VOLUME_OFFSET": [0, 0, 0],
        "QUANTIZED_VOLUME_SCALE": [1, 1, 1],
    }
    ft_bin = positions
    if rgba:
        feature_table["RGBA"] = {"byteOffset": len(ft_bin)}
        ft_bin += np.full((n, 4), 255, dtype="u1").tobytes()
    batch_table = {
        "value": {"byteOffset": 0, "componentType": "FLOAT", "type": "SCALAR"},
        "time": {"byteOffset": 4 * n, "componentType": "FLOAT", "type": "SCALAR"},
    }
    bt_bin = values.astype("<f4").tobytes() + times.astype("<f4").tobytes()

    def padded_json(obj: dict) -> bytes:
        raw = json.dumps(obj).encode()
        return raw + b" " * (-(len(raw) + 28) % 8)

    ft_json, bt_json = padded_json(feature_table), padded_json(batch_table)
    body = ft_json + ft_bin + bt_json + bt_bin
    header = struct.pack(
        "<4sIIIIII",
        b"pnts",
        1,
        28 + len(body),
        len(ft_json),
        len(ft_bin),
        len(bt_json),
        len(bt_bin),
    )
    path.write_bytes(header + body)


def region(west: float, south: float, east: float, north: float, low: float, high: float):
    """Region in radians, with heights scaled the way the original FCX tiler stored them."""
    r = math.radians
    return [r(west), r(south), r(east), r(north), r(low), r(high)]


@pytest.fixture
def tileset_dir(tmp_path: Path) -> Path:
    rng = np.random.default_rng(0)
    leaves = []
    for i, (west, east) in enumerate([(-100.0, -99.0), (-99.0, -98.0)]):
        values = rng.normal(10.0, 5.0, size=50 + i * 10)
        write_pnts(tmp_path / f"{i}_1.pnts", values, np.arange(values.size, dtype=float))
        leaves.append(
            {
                "availability": f"2017-05-17T0{2 + i}:00:00Z/2017-05-17T0{2 + i}:30:00Z",
                "boundingVolume": {"region": region(west, 35.0, east, 36.0, 0.0, 18000.0)},
                "geometricError": 0,
                "content": {"uri": f"{i}_1.pnts"},
            }
        )
    tileset = {
        "asset": {"version": "1.0", "type": "Airborne Radar"},
        "properties": {"epoch": EPOCH},
        "root": {
            "geometricError": 1000,
            "refine": "REPLACE",
            "boundingVolume": {"region": region(-100.0, 35.0, -98.0, 36.0, 0.0, 18000.0)},
            "children": [
                {
                    "availability": "2017-05-17T02:00:00Z/2017-05-17T03:30:00Z",
                    "boundingVolume": {"region": region(-100.0, 35.0, -98.0, 36.0, 0.0, 18000.0)},
                    "geometricError": 100,
                    "content": {"uri": "coarse.pnts"},
                    "children": leaves,
                }
            ],
        },
    }
    (tmp_path / "tileset.json").write_text(json.dumps(tileset))
    return tmp_path
