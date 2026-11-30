"""Domain models."""
from abc import ABC, abstractmethod
from typing import Optional


class Priced(ABC):
    """Something that has a price."""

    @abstractmethod
    def price(self) -> float:
        """Return the price."""


# A product in the catalog.
class Product(Priced):
    sku: str
    title: str = ""

    def __init__(self, sku: str, base_price: float) -> None:
        self.sku = sku
        self.base_price = base_price

    def price(self) -> float:
        return self.base_price


class Order:
    """Customer order."""

    def __init__(self, product: Optional[Product] = None) -> None:
        self.product = product
        self.items: list[Product] = []

    def total(self) -> float:
        return sum(p.price() for p in self.items)

    def cancel(self) -> None:
        pass
