import dataclasses
from dataclasses import dataclass, field

import attr


@dataclass
class Point:
    x: int
    y: int = 0
    tags: list[str] = field(default_factory=list)


@dataclasses.dataclass(frozen=True)
class Frozen:
    value: float


@attr.s(auto_attribs=True)
class Legacy:
    name: str = "n"


class Plain:
    x: int = 1
