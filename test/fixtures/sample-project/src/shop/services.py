"""Services working with models."""
from .models import Order, Product


class OrderService:
    """Creates and stores orders."""

    def __init__(self) -> None:
        self.orders: list[Order] = []

    def create(self, product: Product) -> Order:
        order = Order(product)
        self.orders.append(order)
        return order

    def refund(self, order: Order) -> None:
        raise NotImplementedError


def default_service() -> OrderService:
    return OrderService()
