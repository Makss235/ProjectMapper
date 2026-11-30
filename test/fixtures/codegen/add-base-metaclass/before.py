from abc import ABCMeta


class Base:
    pass


class A(object, metaclass=ABCMeta):
    pass
