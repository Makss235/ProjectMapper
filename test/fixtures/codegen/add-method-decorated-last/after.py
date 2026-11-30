import functools


class A:
    @functools.cache
    def a(self):
        return 1

    def b(self):
        # TODO: Not implemented
        pass
