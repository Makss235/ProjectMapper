from other import Base


class A(Base):
    def a(self):
        return 1

    def b(self, r: "Response", b: Base) -> "Optional[Response]":
        # TODO: Not implemented
        pass
