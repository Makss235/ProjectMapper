from typing import overload
import typing


class Converter:
    @overload
    def convert(self, v: int) -> str: ...

    @typing.overload
    def convert(self, v: str) -> int: ...

    def convert(self, v):
        return v


@overload
def parse(v: int) -> int: ...
@overload
def parse(v: str) -> str: ...
def parse(v):
    return v
