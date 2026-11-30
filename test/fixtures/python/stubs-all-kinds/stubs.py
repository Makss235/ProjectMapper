class Stubs:
    def only_docstring(self):
        """Nothing here yet."""

    def only_pass(self):
        pass

    def only_ellipsis(self):
        ...

    def raise_class(self):
        raise NotImplementedError

    def raise_call(self):
        raise NotImplementedError("x")

    def docstring_and_pass(self):
        """Doc."""
        pass

    def comment_and_pass(self):
        # TODO: Not implemented
        pass

    def one_liner(self): ...


def module_stub():
    pass
