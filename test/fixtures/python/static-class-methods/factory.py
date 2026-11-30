class Color:
    def __init__(self, r: int, g: int, b: int) -> None:
        self.rgb = (r, g, b)

    @staticmethod
    def clamp(v: int) -> int:
        return max(0, min(255, v))

    @classmethod
    def gray(cls, level: int) -> "Color":
        return cls(level, level, level)

    @staticmethod
    def nothing():
        pass
