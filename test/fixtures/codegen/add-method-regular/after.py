"""Module."""


class Session:
    """A session."""

    timeout = 10

    def __init__(self):
        self.headers = {}

    def send(self, request):
        return request  # trailing comment

    def retry_later(self, delay: float) -> None:
        # TODO: Not implemented
        pass


def helper():
    return 1
