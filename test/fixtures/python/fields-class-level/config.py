from typing import ClassVar


class Config:
    debug = False
    name: str = "app"
    timeout: float
    retries: ClassVar[int] = 3
    a = b = 0
    __slots__ = ("x",)
    values = {"k": 1,
              "j": 2}
