#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Calculator."""

# Считает сумму
# по модулю
def f():
    return 0


# Not attached: blank line follows.

def g():
    return 1


# Decorated function.
# pylint: disable=unused-argument
@staticmethod
def h(x):
    return x


class K:
    # Field comment above.
    a = 1
    b = 2  # Trailing comment.

    # Method comment.
    def m(self):
        return 1

    def doc_wins(self):
        """Docstring wins."""
        return 2
