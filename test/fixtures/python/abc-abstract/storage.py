import abc
from abc import ABC, abstractmethod


class Storage(ABC):
    """Interface: all methods are abstract."""

    @abstractmethod
    def load(self, key: str) -> bytes: ...

    @abc.abstractmethod
    def save(self, key: str, data: bytes) -> None:
        raise NotImplementedError


class BaseStorage(ABC):
    """Abstract class: one concrete method."""

    @abstractmethod
    def load(self, key: str) -> bytes: ...

    @abstractmethod
    def close(self) -> None: ...

    def exists(self, key: str) -> bool:
        return self.load(key) is not None


class Empty(ABC):
    pass


class MemoryStorage(BaseStorage):
    def load(self, key: str) -> bytes:
        return b""

    def close(self) -> None:
        pass
