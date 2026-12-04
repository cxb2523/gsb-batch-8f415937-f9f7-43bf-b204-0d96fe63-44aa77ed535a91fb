"""PNG media handler — embed/extract manifests via iTXt chunks.

The handler patches PNG bytes directly at the chunk level rather than
re-encoding through Pillow. This preserves every ancillary chunk verbatim
(``pHYs``, ``gAMA``, ``cHRM``, ``sRGB``, ``bKGD``, ``tIME``, ``iCCP``, plus
any private chunks) and avoids decoding pixel data, which is also faster
for large images.

The manifest rides in the iTXt text inside the same ``<mf:manifest>``
envelope the JPEG XMP path uses, so the two formats share one extraction
contract: only standard metadata containers are scanned (iTXt chunks here,
XMP APP1 segments for JPEG), a record this tool wrote is recognized by its
exact envelope and wins on re-embed/extract, and a chunk a third-party tool
wrote (even with the same ``genblaze:manifest`` keyword, or one it merged
our manifest into) is kept byte-for-byte.
"""

from __future__ import annotations

import html
import json
import os
import struct
import zlib
from collections.abc import Iterable, Iterator
from pathlib import Path

from genblaze_core._utils import MAX_MANIFEST_BYTES
from genblaze_core.exceptions import EmbeddingError
from genblaze_core.media.base import BaseMediaHandler, atomic_write, read_media_bytes
from genblaze_core.models.manifest import Manifest, parse_manifest

ITXT_KEY = "genblaze:manifest"

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"

_MANIFEST_TAG = b"<mf:manifest>"
_MANIFEST_END_TAG = b"</mf:manifest>"

# Fixed iTXt body header _build_itxt() emits for our records: the keyword
# plus its NUL terminator, compression flag 0, compression method 0, an empty
# language tag (single NUL) and an empty translated keyword (single NUL).
# The manifest tag follows immediately, making the whole prefix an exact
# fingerprint of a chunk this tool wrote.
_ITXT_FIXED_HEADER = ITXT_KEY.encode("latin-1") + b"\x00" * 5
_OWN_ITXT_PREFIX = _ITXT_FIXED_HEADER + _MANIFEST_TAG


def _build_itxt(keyword: str, text: str) -> bytes:
    """Build a PNG iTXt chunk (uncompressed) carrying ``text``.

    iTXt body layout (PNG spec §11.3.4.5):
        keyword \\x00 compression_flag(1) compression_method(1)
        language_tag \\x00 translated_keyword \\x00 text
    Compression flag 0 means the text is stored verbatim.
    """
    body = (
        keyword.encode("latin-1")  # keyword
        + b"\x00"
        + b"\x00"  # compression flag (0 = uncompressed)
        + b"\x00"  # compression method (ignored when uncompressed)
        + b"\x00"  # language tag (empty) + null
        + b"\x00"  # translated keyword (empty) + null
        + text.encode("utf-8")  # text — NOT null-terminated
    )
    chunk_type = b"iTXt"
    length = struct.pack(">I", len(body))
    crc = struct.pack(">I", zlib.crc32(chunk_type + body) & 0xFFFFFFFF)
    return length + chunk_type + body + crc


def _build_manifest_itxt(manifest_json: str) -> bytes:
    """Build the exact iTXt chunk this handler writes for a manifest.

    The manifest JSON is XML-escaped inside the ``<mf:manifest>`` element so
    prompt content can't forge the closing tag; this is the byte envelope
    ``_is_own_itxt`` recognizes on re-embed.
    """
    escaped = html.escape(manifest_json, quote=False)
    text = _MANIFEST_TAG.decode("ascii") + escaped + _MANIFEST_END_TAG.decode("ascii")
    return _build_itxt(ITXT_KEY, text)


def _walk_chunks(data: bytes) -> Iterator[tuple[int, bytes, int]]:
    """Yield ``(start, chunk_type, total_size)`` for each chunk in a PNG.

    ``total_size`` includes 4-byte length + 4-byte type + payload + 4-byte CRC,
    so ``data[start : start + total_size]`` is the verbatim chunk bytes.
    Raises ``EmbeddingError`` on bad signature or truncated chunks.
    """
    if data[: len(_PNG_SIGNATURE)] != _PNG_SIGNATURE:
        raise EmbeddingError("Not a valid PNG (signature mismatch)")
    pos = len(_PNG_SIGNATURE)
    while pos < len(data):
        if pos + 12 > len(data):
            raise EmbeddingError("Truncated PNG chunk header")
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        chunk_type = data[pos + 4 : pos + 8]
        total = 12 + length
        if pos + total > len(data):
            raise EmbeddingError(f"Truncated PNG chunk {chunk_type.decode('ascii', 'replace')}")
        yield pos, chunk_type, total
        pos += total


def _itxt_keyword(payload: bytes) -> str | None:
    """Read the keyword field from an iTXt payload, or None if malformed."""
    null_pos = payload.find(b"\x00")
    if null_pos == -1 or null_pos > 79:
        return None
    return payload[:null_pos].decode("latin-1", errors="replace")


def _itxt_text(payload: bytes) -> str:
    """Decode the text field from an uncompressed iTXt payload.

    Low-level structural helper; manifest extraction goes through
    ``_manifest_from_itxt`` so ownership and candidate priority apply.
    """
    null_pos = payload.find(b"\x00")
    if null_pos == -1:
        raise EmbeddingError("Malformed iTXt: missing keyword terminator")
    cursor = null_pos + 1
    if cursor + 2 > len(payload):
        raise EmbeddingError("Malformed iTXt: missing compression bytes")
    if payload[cursor] != 0:
        raise EmbeddingError("Compressed iTXt is not supported for genblaze manifest")
    cursor += 2  # skip compression flag + method
    lang_end = payload.find(b"\x00", cursor)
    if lang_end == -1:
        raise EmbeddingError("Malformed iTXt: missing language terminator")
    cursor = lang_end + 1
    tkw_end = payload.find(b"\x00", cursor)
    if tkw_end == -1:
        raise EmbeddingError("Malformed iTXt: missing translated keyword terminator")
    cursor = tkw_end + 1
    return payload[cursor:].decode("utf-8")


def _itxt_payloads(data: bytes) -> Iterator[tuple[int, int]]:
    """Yield ``(payload_start, payload_end)`` of every iTXt chunk's body.

    Offsets (not slices) keep memory flat on large images. The body spans the
    keyword/header fields and the text; the 4-byte chunk CRC is excluded.
    """
    for pos, chunk_type, total in _walk_chunks(data):
        if chunk_type == b"iTXt":
            yield pos + 8, pos + total - 4


def _is_own_itxt(data: bytes, start: int, end: int) -> bool:
    """True if ``data[start:end]`` is exactly an iTXt body ``_build_manifest_itxt`` wrote.

    Only these chunks are replaced on re-embed. A chunk a third-party tool
    wrote with the same keyword — or one it merged our manifest into, carrying
    its own text/properties — lacks the exact fixed-header-plus-tag prefix or
    the closing tag suffix, so it is kept rather than silently dropped.
    """
    return (
        end - start >= len(_OWN_ITXT_PREFIX) + len(_MANIFEST_END_TAG)
        and data.startswith(_OWN_ITXT_PREFIX, start)
        and data.endswith(_MANIFEST_END_TAG, start, end)
    )


def _decode_manifest(data: bytes, start: int, end: int, source: Path) -> str:
    """Decode the XML-unescaped manifest JSON inside an iTXt body range.

    The ``<mf:manifest>`` element is the same marker the JPEG XMP path uses;
    manifest content is XML-escaped, so it can't contain the raw end tag.
    """
    tag = data.find(_MANIFEST_TAG, start, end)
    if tag == -1:
        raise EmbeddingError(f"Malformed iTXt in {source}: missing <mf:manifest>")
    content_start = tag + len(_MANIFEST_TAG)
    content_end = data.find(_MANIFEST_END_TAG, content_start, end)
    if content_end == -1:
        raise EmbeddingError(f"Malformed iTXt in {source}: unterminated <mf:manifest>")
    if content_end - content_start > MAX_MANIFEST_BYTES:
        raise EmbeddingError(
            f"Embedded manifest exceeds size limit "
            f"({content_end - content_start} > {MAX_MANIFEST_BYTES} bytes)"
        )
    try:
        raw = data[content_start:content_end].decode("utf-8")
    except UnicodeDecodeError as exc:
        raise EmbeddingError(f"Malformed iTXt in {source}: manifest is not UTF-8") from exc
    return html.unescape(raw)


def _manifest_from_itxt(data: bytes, payloads: Iterable[tuple[int, int]], source: Path) -> str:
    """Return the XML-unescaped manifest JSON from the iTXt bodies given.

    ``payloads`` are ``(start, end)`` offsets of real iTXt chunks — never
    arbitrary file bytes, so a ``<mf:manifest>`` string planted in tEXt/zTXt,
    IDAT or a private chunk can't shadow the embedded one. A chunk genblaze
    wrote wins over a third-party candidate; otherwise the first body
    containing the manifest tag is used.
    """
    saw_itxt = False
    fallback: tuple[int, int] | None = None
    for start, end in payloads:
        payload_size = end - start
        # Cap before slicing — a hostile PNG could declare a giant iTXt that
        # would otherwise allocate hundreds of MB only to be rejected later.
        if payload_size > MAX_MANIFEST_BYTES:
            raise EmbeddingError(
                f"Embedded manifest exceeds size limit "
                f"({payload_size} > {MAX_MANIFEST_BYTES} bytes)"
            )
        saw_itxt = True
        if _is_own_itxt(data, start, end):
            return _decode_manifest(data, start, end, source)
        if fallback is None and data.find(_MANIFEST_TAG, start, end) != -1:
            fallback = (start, end)
    if fallback is not None:
        return _decode_manifest(data, *fallback, source)
    if saw_itxt:
        raise EmbeddingError(f"No genblaze manifest in any iTXt chunk in {source}")
    raise EmbeddingError(f"No genblaze manifest found in {source}")


def _extract_text(data: bytes, source: str | os.PathLike[str] | Path = "png") -> str:
    """Return the XML-unescaped manifest JSON from the genblaze iTXt record.

    Module-level extraction entry point (kept for the handler and callers
    that used it directly); the ownership-aware candidate selection lives in
    ``_manifest_from_itxt``.
    """
    return _manifest_from_itxt(data, _itxt_payloads(data), Path(source))


def _embed_chunks(data: bytes, manifest_json: str) -> bytes:
    """Return new PNG bytes with one genblaze iTXt chunk inserted after IHDR.

    Only iTXt chunks this tool wrote (exact own envelope) are dropped, so
    re-embed replaces the previous genblaze record and produces exactly one.
    Third-party iTXt — including chunks using the same
    ``genblaze:manifest`` keyword or merging our manifest with their own
    content — is copied verbatim. Every other chunk (pHYs, gAMA, cHRM,
    sRGB, iCCP, tIME, bKGD, custom) is copied verbatim too. The new chunk is
    always emitted immediately after IHDR, as the PNG text-chunk ordering
    guidance prefers.
    """
    new_itxt = _build_manifest_itxt(manifest_json)
    out = bytearray(_PNG_SIGNATURE)
    saw_ihdr = False

    for pos, chunk_type, total in _walk_chunks(data):
        payload_start = pos + 8
        payload_end = pos + total - 4
        if chunk_type == b"iTXt" and _is_own_itxt(data, payload_start, payload_end):
            continue  # replace a chunk this tool wrote; re-add a single fresh one below
        out += data[pos : pos + total]
        if chunk_type == b"IHDR":
            saw_ihdr = True
            out += new_itxt  # iTXt right after IHDR is always spec-valid

    if not saw_ihdr:
        raise EmbeddingError("Not a valid PNG (no IHDR chunk)")
    return bytes(out)


class PngHandler(BaseMediaHandler):
    """Embed and extract manifests in PNG iTXt metadata chunks."""

    def embed(
        self,
        source: str | os.PathLike[str],
        manifest: Manifest,
        output: str | os.PathLike[str] | None = None,
    ) -> Path:
        try:
            # Coerce both source= and output= — either being a bare str
            # would leak into the -> Path contract below (#225).
            source = Path(source)
            output = Path(output) if output else source
            data = read_media_bytes(source)
            new_data = _embed_chunks(data, manifest.to_canonical_json())
            with atomic_write(output) as tmp:
                tmp.write_bytes(new_data)
            return output
        except EmbeddingError:
            raise
        except Exception as exc:
            raise EmbeddingError(f"Failed to embed manifest in PNG: {exc}") from exc

    def extract(self, source: str | os.PathLike[str]) -> Manifest:
        try:
            # read_media_bytes() already coerces — no need to double it here.
            data = read_media_bytes(source)
            manifest_json = _extract_text(data, source)
            return parse_manifest(json.loads(manifest_json))
        except EmbeddingError:
            raise
        except Exception as exc:
            raise EmbeddingError(f"Failed to extract manifest from PNG: {exc}") from exc

    @staticmethod
    def capabilities() -> list[str]:
        return ["image/png"]
