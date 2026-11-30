from typing import Dict, List, Mapping, Optional, Sequence, Set, Tuple, Union


class Node:
    pass


class Graph:
    root: Node
    maybe: Optional[Node]
    maybe2: Node | None
    maybe3: Union[Node, None]
    many: list[Node]
    many2: List[Node]
    by_name: dict[str, Node]
    by_name2: Dict[str, Node]
    mapping: Mapping[str, Node]
    seq: Sequence[Node]
    unique: Set[Node]
    pair: Tuple[Node, ...]
    quoted: "Optional[Node]"
    parent: Optional["Graph"]

    def add(self, node: Node) -> "Graph":
        return self
