try:
    from compat.fast import Parser
except ImportError:
    Parser = None

try:
    import simplejson as json
except ImportError:
    import json

with open(__file__):
    class InWith:
        pass


class MyParser(Parser):
    pass
