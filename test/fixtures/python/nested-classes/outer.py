class Outer:
    """Outer class."""

    class Inner:
        def work(self):
            return 1

        class Deepest:
            def todo(self):
                pass

    def make(self) -> "Outer.Inner":
        return Outer.Inner()

    def build(self):
        class Local:
            pass
        return Local


def factory():
    class Hidden:
        pass
    return Hidden
