from shop.models import Product


def test_price():
    assert Product("a", 2.0).price() == 2.0
