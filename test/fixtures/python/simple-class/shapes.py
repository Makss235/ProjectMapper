"""Geometric shapes."""


class Point:
    """A point on a plane."""

    origin = None

    def __init__(self, x: float, y: float) -> None:
        self.x = x
        self.y = y

    def distance(self, other: "Point") -> float:
        """Euclidean distance."""
        return ((self.x - other.x) ** 2 + (self.y - other.y) ** 2) ** 0.5

    def _cache_key(self):
        return (self.x, self.y)

    def __private(self):
        return 1

    def __repr__(self) -> str:
        return f"Point({self.x}, {self.y})"
