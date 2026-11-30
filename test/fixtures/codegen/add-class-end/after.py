"""Module."""


class Session:
    """A session."""

    timeout = 10

    def __init__(self):
        self.headers = {}

    def send(self, request):
        return request  # trailing comment


def helper():
    return 1


class RetryPolicy:
    """Retry rules."""
