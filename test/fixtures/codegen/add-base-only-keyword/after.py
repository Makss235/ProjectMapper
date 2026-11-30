from abc import ABCMeta


class Base:
    pass


class A(Base, metaclass=ABCMeta):
    pass
