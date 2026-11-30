from abc import ABCMeta, abstractmethod
import abc


class Plugin(metaclass=ABCMeta):
    @abstractmethod
    def run(self) -> None:
        pass


class Hook(object, metaclass=abc.ABCMeta):
    @abstractmethod
    def fire(self) -> None:
        pass

    def name(self) -> str:
        return "hook"


class Registry(type):
    pass


class Registered(metaclass=Registry):
    def ok(self):
        return True
