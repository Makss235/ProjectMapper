import functools


class A:
    @functools.cache
    def a(self):
        return 1
