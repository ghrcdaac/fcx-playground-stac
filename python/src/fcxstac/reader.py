"""Byte readers: fetch whole files or byte ranges from a URL or a local path.

Point-cloud tiles can be large. Most of what we need for STAC metadata (point
counts, property names) lives in the first few hundred bytes of each tile, so we
read byte ranges instead of downloading whole files.
"""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


class ByteReader(Protocol):
    def read_json(self, href: str) -> dict: ...

    def read_range(
        self, href: str, start: int, length: int, allow_short: bool = False
    ) -> bytes: ...


class HttpReader:
    """Reads over HTTP(S) with retries, using HTTP Range requests for partial reads."""

    def __init__(self, timeout: float = 30.0) -> None:
        self.timeout = timeout
        self.session = requests.Session()
        retry = Retry(total=4, backoff_factor=0.5, status_forcelist=(429, 500, 502, 503, 504))
        self.session.mount("https://", HTTPAdapter(max_retries=retry))
        self.session.headers["User-Agent"] = "fcxstac/0.1"

    def read_json(self, href: str) -> dict:
        response = self.session.get(href, timeout=self.timeout)
        response.raise_for_status()
        return response.json()

    def read_range(self, href: str, start: int, length: int, allow_short: bool = False) -> bytes:
        headers = {"Range": f"bytes={start}-{start + length - 1}"}
        response = self.session.get(href, headers=headers, timeout=self.timeout)
        response.raise_for_status()
        data = response.content
        if response.status_code == 200:  # server ignored Range and sent the whole file
            data = data[start : start + length]
        if len(data) != length and not (allow_short and data):
            raise OSError(f"Expected {length} bytes from {href}, got {len(data)}")
        return data


class LocalReader:
    """Reads files from disk. Used by tests and for tilesets you generated locally."""

    def read_json(self, href: str) -> dict:
        import json

        return json.loads(Path(href).read_text(encoding="utf-8"))

    def read_range(self, href: str, start: int, length: int, allow_short: bool = False) -> bytes:
        with open(href, "rb") as f:
            f.seek(start)
            data = f.read(length)
        if len(data) != length and not (allow_short and data):
            raise OSError(f"Expected {length} bytes from {href}, got {len(data)}")
        return data


def reader_for(href: str) -> ByteReader:
    return HttpReader() if href.startswith(("http://", "https://")) else LocalReader()
