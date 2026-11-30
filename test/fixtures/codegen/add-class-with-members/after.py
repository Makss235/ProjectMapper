class BasePolicy:
    pass


class RetryPolicy(BasePolicy):
    max_retries: int

    def should_retry(self, response: "Response") -> bool:
        # TODO: Not implemented
        pass
