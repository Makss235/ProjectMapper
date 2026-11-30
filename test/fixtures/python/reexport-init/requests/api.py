from . import sessions


def get(url):
    with sessions.Session() as s:
        return s.request("GET", url)
