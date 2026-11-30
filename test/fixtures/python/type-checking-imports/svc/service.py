from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from svc.repo import Repo


class Service:
    repo: Repo

    def use(self, other: "Repo") -> None:
        pass
