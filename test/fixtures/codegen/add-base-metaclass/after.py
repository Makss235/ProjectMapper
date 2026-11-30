from abc import ABCMeta


class Base:
    pass


class A(object, Base, metaclass=ABCMeta):
    pass
