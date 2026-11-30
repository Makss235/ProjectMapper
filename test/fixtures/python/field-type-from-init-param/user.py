class Address:
    pass


class User:
    def __init__(self, name: str, address: Address, age=0, *, nick: "str | None" = None) -> None:
        self.name = name
        self.address = address
        self.age = age
        self.nick = nick
        self.label = name.upper()

    def update(self, address: Address) -> None:
        self.other = address
