"""Look up archived source granules in a STAC API (here: CMR-STAC at a data center).

These become `derived_from` links, so every visualization item can be traced back
to the original file a researcher would download.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime

import requests

from .reader import HttpReader

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class SourceGranule:
    id: str
    href: str  # the STAC Item's self link


class StacApi:
    def __init__(self, root: str, reader: HttpReader | None = None) -> None:
        self.root = root.rstrip("/")
        self.reader = reader or HttpReader()

    def collection_href(self, collection_id: str) -> str:
        return f"{self.root}/collections/{collection_id}"

    def find_granules(
        self, collection_id: str, start: datetime, end: datetime, limit: int = 100
    ) -> list[SourceGranule]:
        """Items in `collection_id` overlapping [start, end]. Returns [] if the API is down."""
        interval = f"{start:%Y-%m-%dT%H:%M:%SZ}/{end:%Y-%m-%dT%H:%M:%SZ}"
        url = f"{self.root}/search?collections={collection_id}&datetime={interval}&limit={limit}"
        try:
            page = self.reader.read_json(url)
        except (requests.RequestException, ValueError) as exc:
            log.warning("Source lookup failed for %s %s: %s", collection_id, interval, exc)
            return []
        granules = []
        for feature in page.get("features", []):
            self_link = next((lk["href"] for lk in feature["links"] if lk["rel"] == "self"), None)
            if self_link:
                granules.append(SourceGranule(feature["id"], self_link))
        return granules
