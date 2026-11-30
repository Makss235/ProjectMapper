class Impl:
    def not_implemented_value(self, other):
        return NotImplemented

    def pass_inside_if(self, flag):
        if flag:
            pass

    def two_statements(self):
        pass
        pass

    def raise_other(self):
        raise ValueError("no")

    def returns_none(self):
        return None
