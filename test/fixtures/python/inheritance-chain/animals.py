class Animal:
    def speak(self) -> str:
        return "..."


class Mammal(Animal):
    pass


class Dog(Mammal):
    def speak(self) -> str:
        return "woof"
