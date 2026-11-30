from typing import Protocol
import typing


class Closeable(Protocol):
    def close(self) -> None:
        ...


class Readable(typing.Protocol):
    name: str

    def read(self, n: int = -1) -> bytes:
        return b""


class OnlyFields(Protocol):
    size: int


class File(Closeable):
    def close(self) -> None:
        print("closed")
