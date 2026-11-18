"""Streaming statistics, so we never hold every point of a flight in memory."""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import numpy as np


@dataclass
class RunningStats:
    count: int = 0
    minimum: float = math.inf
    maximum: float = -math.inf
    _mean: float = 0.0
    _m2: float = field(default=0.0, repr=False)

    def update(self, values: np.ndarray) -> None:
        values = values[np.isfinite(values)].astype(np.float64)
        if values.size == 0:
            return
        n, mean = values.size, float(values.mean())
        m2 = float(((values - mean) ** 2).sum())
        # Chan et al. parallel combination of mean / sum of squared deviations.
        delta = mean - self._mean
        total = self.count + n
        self._mean += delta * n / total
        self._m2 += m2 + delta**2 * self.count * n / total
        self.count = total
        self.minimum = min(self.minimum, float(values.min()))
        self.maximum = max(self.maximum, float(values.max()))

    @property
    def mean(self) -> float:
        return self._mean

    @property
    def variance(self) -> float:
        return self._m2 / self.count if self.count else 0.0

    @property
    def stddev(self) -> float:
        return math.sqrt(self.variance)
