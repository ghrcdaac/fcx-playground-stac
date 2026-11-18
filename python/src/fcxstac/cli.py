"""Command line entry point.

fcxstac build --config datasets.json --out ../catalog
"""

from __future__ import annotations

import argparse
import logging
from pathlib import Path

from .build import build_catalog
from .config import load_config


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="fcxstac", description="STAC for 3D Tiles point clouds")
    sub = parser.add_subparsers(dest="command", required=True)
    build = sub.add_parser("build", help="Build a static STAC catalog from tilesets")
    build.add_argument("--config", type=Path, default=Path("datasets.json"))
    build.add_argument("--out", type=Path, default=Path("../catalog"))
    build.add_argument("--no-stats", action="store_true", help="Skip reading point values")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    catalog = build_catalog(load_config(args.config), args.out, with_statistics=not args.no_stats)
    count = sum(1 for _ in catalog.get_items(recursive=True))
    print(f"Wrote {count} items to {args.out.resolve()}")


if __name__ == "__main__":
    main()
