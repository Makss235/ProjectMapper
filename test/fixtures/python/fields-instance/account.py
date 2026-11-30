class Account:
    def deposit(self, amount):
        self.balance = self.balance + amount
        self.history.append(amount)

    def __init__(self, owner):
        self.owner = owner
        self.balance: int = 0
        if owner:
            self.active = True
        self.a, self.b = 1, 2

    def reset(self):
        self.balance = 0
        self.closed = True

        def inner():
            self.hidden = 1

    @staticmethod
    def helper(self):
        self.not_a_field = 1
