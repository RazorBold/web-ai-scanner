"""Pembatas ukuran kiriman dan percobaan login."""
import time
from collections import OrderedDict

from starlette.responses import JSONResponse

from app.core.uploads import MAX_BYTES

# Sedikit lebih besar dari batas file, untuk pembungkus formulirnya
MAX_BODY = MAX_BYTES + 256 * 1024


class BodyTooLarge(Exception):
    pass


class LimitBody:
    """Tolak kiriman yang terlalu besar sebelum memenuhi memori atau disk."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        length = dict(scope["headers"]).get(b"content-length", b"0")
        too_large = JSONResponse({"detail": "Ukuran file maksimal 15 MB"}, status_code=413)
        if not length.isdigit() or int(length) > MAX_BODY:
            return await too_large(scope, receive, send)

        received = 0
        started = False

        async def counted():
            nonlocal received
            message = await receive()
            received += len(message.get("body", b""))
            if received > MAX_BODY:
                raise BodyTooLarge
            return message

        async def tracked(message):
            nonlocal started
            started = True
            await send(message)

        try:
            await self.app(scope, counted, tracked)
        except BodyTooLarge:
            if not started:
                await too_large(scope, receive, send)


class LoginGuard:
    """Setelah beberapa kali salah, akun itu harus menunggu. Dihitung juga untuk username yang tidak ada,
    supaya orang luar tidak bisa menebak username mana yang terdaftar."""

    def __init__(self, tries: int = 8, window: int = 300, size: int = 10_000):
        self.tries, self.window, self.size = tries, window, size
        self.failures: OrderedDict[str, list[float]] = OrderedDict()

    def wait(self, key: str) -> int:
        now = time.monotonic()
        recent = [t for t in self.failures.get(key, []) if now - t < self.window]
        if len(recent) < self.tries:
            return 0
        return int(self.window - (now - recent[-self.tries])) + 1

    def fail(self, key: str) -> None:
        now = time.monotonic()
        recent = [t for t in self.failures.pop(key, []) if now - t < self.window]
        self.failures[key] = [*recent, now][-self.tries:]
        while len(self.failures) > self.size:
            self.failures.popitem(last=False)

    def clear(self, key: str) -> None:
        self.failures.pop(key, None)


login_guard = LoginGuard()
