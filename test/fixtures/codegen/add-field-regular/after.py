"""Module."""


class Session:
    """A session."""

    timeout = 10
    retries: int

    def __init__(self):
        self.headers = {}

    def send(self, request):
        return request  # trailing comment


def helper():
    return 1
