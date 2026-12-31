"""One-time encryption for Optic's working files.

Overwrite-then-delete does not reliably erase data on SSD or APFS (wear
leveling and copy-on-write). Optic therefore keeps document text in memory and,
when a temp file is required, writes only ciphertext under a one-time key.
Purge destroys that key. The ciphertext that remains until the file is unlinked
cannot be opened.

AES-GCM via cryptography (which Hermes installs), or an HMAC-SHA256 keystream
from the standard library without it. The receipt names which one ran. None of them claim that overwriting the file erased plaintext, because
plaintext was never written.
"""

from __future__ import annotations

import hashlib
import os
import secrets
from pathlib import Path
from typing import Optional

from ..storage import get_optic_data_dir


def work_root() -> Path:
    """Prefer a RAM-backed directory. Encrypt either way; tmpfs is not a promise."""
    shm = Path("/dev/shm")
    try:
        if shm.is_dir() and os.access(shm, os.W_OK):
            return shm / "optic-work"
    except OSError:
        pass
    return get_optic_data_dir() / "work"


class Sealer:
    name = "none"

    def __init__(self) -> None:
        self.destroyed = False

    def seal(self, data: bytes) -> bytes:
        raise NotImplementedError

    def open(self, blob: bytes) -> bytes:
        raise NotImplementedError

    def destroy(self) -> None:
        self.destroyed = True


class _AesSealer(Sealer):
    name = "aes-gcm"

    def __init__(self) -> None:
        super().__init__()
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM

        self._key = bytearray(AESGCM.generate_key(bit_length=256))
        self._aes = AESGCM

    def seal(self, data: bytes) -> bytes:
        if self.destroyed:
            raise RuntimeError("AES key already destroyed")
        nonce = secrets.token_bytes(12)
        ct = self._aes(bytes(self._key)).encrypt(nonce, data, b"optic-work")
        return b"OPTIC1" + nonce + ct

    def open(self, blob: bytes) -> bytes:
        if self.destroyed or not self._key:
            raise RuntimeError("AES key already destroyed")
        if not blob.startswith(b"OPTIC1") or len(blob) < 13:
            raise ValueError("not an Optic AES working file")
        nonce, ct = blob[6:18], blob[18:]
        return self._aes(bytes(self._key)).decrypt(nonce, ct, b"optic-work")

    def destroy(self) -> None:
        for i in range(len(self._key)):
            self._key[i] = 0
        self._key = bytearray()
        self.destroyed = True


class _HmacSealer(Sealer):
    """Last resort when cryptography is not installed."""

    name = "hmac-sha256"

    def __init__(self) -> None:
        super().__init__()
        self._key = bytearray(secrets.token_bytes(32))

    def _stream(self, nonce: bytes, n: int) -> bytes:
        out = bytearray()
        counter = 0
        while len(out) < n:
            out.extend(hashlib.sha256(bytes(self._key) + nonce + counter.to_bytes(4, "big")).digest())
            counter += 1
        return bytes(out[:n])

    def seal(self, data: bytes) -> bytes:
        if self.destroyed:
            raise RuntimeError("HMAC key already destroyed")
        nonce = secrets.token_bytes(16)
        stream = self._stream(nonce, len(data))
        body = bytes(a ^ b for a, b in zip(data, stream))
        return b"OPTIC2" + nonce + body

    def open(self, blob: bytes) -> bytes:
        if self.destroyed or not self._key:
            raise RuntimeError("HMAC key already destroyed")
        if not blob.startswith(b"OPTIC2") or len(blob) < 22:
            raise ValueError("not an Optic HMAC working file")
        nonce, body = blob[6:22], blob[22:]
        stream = self._stream(nonce, len(body))
        return bytes(a ^ b for a, b in zip(body, stream))

    def destroy(self) -> None:
        for i in range(len(self._key)):
            self._key[i] = 0
        self._key = bytearray()
        self.destroyed = True


def open_sealer() -> Sealer:
    try:
        return _AesSealer()
    except Exception:
        pass
    return _HmacSealer()


def on_tmpfs(path: Optional[Path]) -> bool:
    try:
        return str(path or "").startswith("/dev/shm")
    except Exception:
        return False
