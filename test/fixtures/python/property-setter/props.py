from abc import abstractmethod


class Temperature:
    def __init__(self) -> None:
        self._celsius = 0.0

    @property
    def celsius(self) -> float:
        """Temperature in degrees Celsius."""
        return self._celsius

    @celsius.setter
    def celsius(self, value: float) -> None:
        self._celsius = value

    @celsius.deleter
    def celsius(self) -> None:
        del self._celsius

    @property
    def kelvin(self):
        return self._celsius + 273.15

    @property
    @abstractmethod
    def unit(self) -> str: ...
