import asyncio


class Client:
    async def fetch(self, url: str) -> bytes:
        await asyncio.sleep(0)
        return b""

    async def close(self) -> None:
        pass


async def main() -> None:
    client = Client()
    await client.fetch("x")
