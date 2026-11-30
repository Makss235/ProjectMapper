from .adapters import HTTPAdapter
from .models import Request


class SessionRedirectMixin:
    def resolve_redirects(self, resp):
        return []


class Session(SessionRedirectMixin):
    def __init__(self):
        self.adapters = {}

    def mount(self, prefix: str, adapter: HTTPAdapter) -> None:
        self.adapters[prefix] = adapter

    def request(self, method, url) -> Request:
        return Request()


def session():
    return Session()
