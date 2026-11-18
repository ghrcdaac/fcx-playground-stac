"""Minimal reader for 3D Tiles Point Cloud (.pnts) tiles.

A .pnts file is laid out as:

    28-byte header | feature table JSON | feature table binary
                   | batch table JSON   | batch table binary

The feature table holds positions and the point count (POINTS_LENGTH). The batch
table holds per-point properties such as radar reflectivity ("value") and time.
Spec: https://github.com/CesiumGS/3d-tiles/tree/main/specification/TileFormats/PointCloud
"""

from __future__ import annotations

import json
import struct
from dataclasses import dataclass

import numpy as np

from .reader import ByteReader

HEADER = struct.Struct("<4sIIIIII")
PREFETCH = 4096

# 3D Tiles componentType -> (numpy dtype, STAC pointcloud "type")
COMPONENT_TYPES: dict[str, tuple[str, str]] = {
    "BYTE": ("<i1", "signed"),
    "UNSIGNED_BYTE": ("<u1", "unsigned"),
    "SHORT": ("<i2", "signed"),
    "UNSIGNED_SHORT": ("<u2", "unsigned"),
    "INT": ("<i4", "signed"),
    "UNSIGNED_INT": ("<u4", "unsigned"),
    "FLOAT": ("<f4", "floating"),
    "DOUBLE": ("<f8", "floating"),
}
COMPONENTS_PER_TYPE = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


@dataclass(frozen=True)
class PntsProperty:
    name: str
    component_type: str
    type: str
    byte_offset: int

    @property
    def dtype(self) -> np.dtype:
        return np.dtype(COMPONENT_TYPES[self.component_type][0])

    @property
    def components(self) -> int:
        return COMPONENTS_PER_TYPE[self.type]


@dataclass(frozen=True)
class PntsInfo:
    href: str
    points: int
    feature_table: dict
    properties: dict[str, PntsProperty]
    batch_binary_offset: int

    @property
    def has_rgb(self) -> bool:
        return any(k in self.feature_table for k in ("RGB", "RGBA", "RGB565"))


def read_info(reader: ByteReader, href: str) -> PntsInfo:
    """Read the header and JSON tables of a .pnts tile (never the point data itself)."""
    # One request usually covers the header and the (small) feature table JSON.
    head = reader.read_range(href, 0, PREFETCH, allow_short=True)
    magic, version, _length, ft_json_len, ft_bin_len, bt_json_len, _bt_bin_len = HEADER.unpack(
        head[: HEADER.size]
    )
    if magic != b"pnts":
        raise ValueError(f"{href} is not a .pnts tile (magic={magic!r})")
    if version != 1:
        raise ValueError(f"{href}: unsupported .pnts version {version}")

    ft_end = HEADER.size + ft_json_len
    ft_raw = head[HEADER.size : ft_end] if len(head) >= ft_end else None
    feature_table = json.loads(ft_raw or reader.read_range(href, HEADER.size, ft_json_len))
    batch_json_offset = HEADER.size + ft_json_len + ft_bin_len
    batch_table = (
        json.loads(reader.read_range(href, batch_json_offset, bt_json_len)) if bt_json_len else {}
    )
    properties = {
        name: PntsProperty(name, spec["componentType"], spec["type"], spec["byteOffset"])
        for name, spec in batch_table.items()
        if isinstance(spec, dict) and "byteOffset" in spec
    }
    return PntsInfo(
        href=href,
        points=int(feature_table["POINTS_LENGTH"]),
        feature_table=feature_table,
        properties=properties,
        batch_binary_offset=batch_json_offset + bt_json_len,
    )


def read_property(reader: ByteReader, info: PntsInfo, name: str) -> np.ndarray:
    """Read one batch-table property for every point in the tile."""
    prop = info.properties[name]
    length = info.points * prop.components * prop.dtype.itemsize
    raw = reader.read_range(info.href, info.batch_binary_offset + prop.byte_offset, length)
    values = np.frombuffer(raw, dtype=prop.dtype)
    return values.reshape(info.points, prop.components) if prop.components > 1 else values
