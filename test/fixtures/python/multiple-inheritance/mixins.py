class JsonMixin:
    def to_json(self) -> str:
        return "{}"


class ReprMixin:
    def __repr__(self) -> str:
        return "<obj>"


class Model(JsonMixin, ReprMixin, dict):
    pass
