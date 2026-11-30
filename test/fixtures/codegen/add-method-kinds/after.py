class A:
    x = 1

    @classmethod
    def make(cls, v: int) -> "A":
        """Factory."""
        # TODO: Not implemented
        raise NotImplementedError

    @staticmethod
    def check(v, *, strict: bool = False) -> bool:
        # TODO: Not implemented
        raise NotImplementedError

    async def fetch(self, url: str) -> bytes:
        # TODO: Not implemented
        raise NotImplementedError
