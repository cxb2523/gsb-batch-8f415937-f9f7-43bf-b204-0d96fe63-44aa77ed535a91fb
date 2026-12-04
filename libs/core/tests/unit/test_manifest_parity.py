"""Cross-format parity tests for manifest embedding (JPEG XMP APP1 vs PNG iTXt).

The task contract is format-independent: the same canonical manifest written
into either container must extract and verify; re-embedding replaces only the
record this tool wrote (third-party metadata — including a same-keyword PNG
iTXt or a merged XMP packet — survives verbatim); stripping the tool's own
record restores the original bytes exactly; and a ``<mf:manifest>`` string
planted outside the standard metadata container can never shadow the real
record. Every sample is generated locally with Pillow + raw chunk/segment
splicing — no network or external service.

The parsers below walk each container independently of the production code.
"""

from __future__ import annotations

import struct
import zlib
from pathlib import Path

import pytest
from genblaze_core.media.jpeg import JpegHandler
from genblaze_core.media.png import PngHandler
from genblaze_core.models import Manifest
from genblaze_core.models.run import Run
from genblaze_core.models.step import Step
from PIL import Image

FORMATS = ["jpeg", "png"]

_MF_OPEN = b"<mf:manifest>"
_MF_CLOSE = b"</mf:manifest>"

# --- Independent JPEG segment helpers ---------------------------------------

_JPEG_SOI = b"\xff\xd8"
_XMP_APP1_HEADER = b"http://ns.adobe.com/xap/1.0/\x00"
# Fingerprint of a packet genblaze's _build_xmp writes (prefix through the
# opening manifest tag + the exact closing suffix).
_OWN_JPEG_PREFIX = (
    b'<?xpacket begin="\xc3\xaf\xc2\xbb\xc2\xbf" id="W5M0MpCehiHzreSzNTczkc9d"?>'
    b'<x:xmpmeta xmlns:x="adobe:ns:meta/">'
    b'<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"'
    b' xmlns:mf="https://github.com/backblaze-labs/genblaze/ns/1.0/">'
    b'<rdf:Description rdf:about="">' + _MF_OPEN
)
_OWN_JPEG_SUFFIX = _MF_CLOSE + b"</rdf:Description></rdf:RDF></x:xmpmeta>" + b'<?xpacket end="w"?>'


def _jpeg_header_segments(data: bytes) -> list[tuple[int, int, int]]:
    """Independent walk of JPEG header segments before the first SOS.

    Returns ``(start, marker, end)`` with ``data[start:end]`` the verbatim
    segment (marker + length + payload).
    """
    assert data[:2] == _JPEG_SOI
    out: list[tuple[int, int, int]] = []
    pos = 2
    while data[pos + 1] != 0xDA:  # SOS
        assert data[pos] == 0xFF
        length = struct.unpack(">H", data[pos + 2 : pos + 4])[0]
        out.append((pos, data[pos + 1], pos + 2 + length))
        pos += 2 + length
    return out


def _jpeg_is_own(data: bytes, start: int, marker: int, end: int) -> bool:
    if marker != 0xE1:
        return False
    payload = data[start + 4 : end]
    if not payload.startswith(_XMP_APP1_HEADER):
        return False
    packet = payload[len(_XMP_APP1_HEADER) :]
    return packet.startswith(_OWN_JPEG_PREFIX) and packet.endswith(_OWN_JPEG_SUFFIX)


def _jpeg_own_count(data: bytes) -> int:
    return sum(1 for s, m, e in _jpeg_header_segments(data) if _jpeg_is_own(data, s, m, e))


def _jpeg_strip_own(data: bytes) -> bytes:
    out = bytearray()
    cursor = 0
    for start, marker, end in _jpeg_header_segments(data):
        if _jpeg_is_own(data, start, marker, end):
            out += data[cursor:start]
            cursor = end
    out += data[cursor:]
    return bytes(out)


def _jpeg_markers(data: bytes) -> list[int]:
    return [m for _, m, _ in _jpeg_header_segments(data)]


# --- Independent PNG chunk helpers ------------------------------------------

_PNG_SIG = b"\x89PNG\r\n\x1a\n"
_ITXT_KEY = b"genblaze:manifest"
_OWN_PNG_PREFIX = _ITXT_KEY + b"\x00" * 5 + _MF_OPEN


def _png_chunks(data: bytes) -> list[tuple[int, bytes, bytes]]:
    assert data[: len(_PNG_SIG)] == _PNG_SIG
    out: list[tuple[int, bytes, bytes]] = []
    pos = len(_PNG_SIG)
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        end = pos + 12 + length
        out.append((pos, ctype, data[pos:end]))
        pos = end
    return out


def _png_is_own(raw: bytes) -> bool:
    if raw[4:8] != b"iTXt":
        return False
    body = raw[8:-4]
    return body.startswith(_OWN_PNG_PREFIX) and body.endswith(_MF_CLOSE)


def _png_own_count(data: bytes) -> int:
    return sum(1 for _, _, raw in _png_chunks(data) if _png_is_own(raw))


def _png_strip_own(data: bytes) -> bytes:
    return _PNG_SIG + b"".join(raw for _, _, raw in _png_chunks(data) if not _png_is_own(raw))


def _png_types(data: bytes) -> list[bytes]:
    return [ct for _, ct, _ in _png_chunks(data)]


def _png_chunk(ctype: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + ctype
        + payload
        + struct.pack(">I", zlib.crc32(ctype + payload) & 0xFFFFFFFF)
    )


def _png_minimal_with(extra: list[tuple[bytes, bytes]]) -> bytes:
    """Valid 1x1 RGB PNG with caller chunks inserted between IHDR and IDAT."""
    ihdr = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    idat = zlib.compress(b"\x00\xff\xff\xff")
    out = _PNG_SIG + _png_chunk(b"IHDR", ihdr)
    for ctype, payload in extra:
        out += _png_chunk(ctype, payload)
    return out + _png_chunk(b"IDAT", idat) + _png_chunk(b"IEND", b"")


# --- Shared scenario fixtures -------------------------------------------------


def _manifest(prompt: str) -> Manifest:
    return Manifest.from_run(Run(steps=[Step(provider="test", model="test-model", prompt=prompt)]))


def _handler(fmt: str) -> JpegHandler | PngHandler:
    return JpegHandler() if fmt == "jpeg" else PngHandler()


def _rich_base(tmp_path: Path, fmt: str) -> Path:
    """Generate a local sample carrying rich third-party metadata."""
    path = tmp_path / f"rich.{fmt}"
    if fmt == "jpeg":
        exif = Image.Exif()
        exif[0x010F] = "ParityCam"  # Make
        icc = b"\x00ICC-PROFILE-BLOB" + b"Z" * 64
        foreign_xmp = (
            b'<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>'
            b'<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF>'
            b'<rdf:Description rdf:about="" '
            b'xmlns:dc="http://purl.org/dc/elements/1.1/">'
            b"<dc:creator>ThirdParty Tool</dc:creator>"
            b"</rdf:Description></rdf:RDF></x:xmpmeta>"
            b'<?xpacket end="w"?>'
        )
        Image.new("RGB", (32, 32), (7, 8, 9)).save(
            path, "JPEG", exif=exif, icc_profile=icc, xmp=foreign_xmp, quality=85
        )
    else:
        phys = struct.pack(">IIB", 2835, 2835, 1)
        # Third-party iTXt using the same keyword but own (non-genblaze) text.
        third_itxt_body = _ITXT_KEY + b"\x00" * 5 + b"ThirdPartyTool metadata v1"
        path.write_bytes(
            _png_minimal_with(
                [
                    (b"pHYs", phys),
                    (b"tEXt", b"Comment\x00written by another tool"),
                    (b"iTXt", third_itxt_body),
                    (b"prVt", b"private-blob-\x00\xff"),
                ]
            )
        )
    return path


def _third_party_signatures(fmt: str, data: bytes) -> list[bytes]:
    if fmt == "jpeg":
        return [b"ParityCam", b"ICC-PROFILE-BLOB", b"<dc:creator>ThirdParty Tool</dc:creator>"]
    return [
        struct.pack(">IIB", 2835, 2835, 1),  # pHYs payload
        b"Comment\x00written by another tool",
        b"ThirdPartyTool metadata v1",
        b"private-blob-\x00\xff",
    ]


def _strip_own(data: bytes, fmt: str) -> bytes:
    return _jpeg_strip_own(data) if fmt == "jpeg" else _png_strip_own(data)


def _own_count(data: bytes, fmt: str) -> int:
    return _jpeg_own_count(data) if fmt == "jpeg" else _png_own_count(data)


def _plant_forgery(path: Path, fmt: str, planted: Manifest) -> None:
    """Plant a <mf:manifest> decoy OUTSIDE the standard metadata container."""
    element = _MF_OPEN + planted.to_canonical_json().encode("utf-8") + _MF_CLOSE
    if fmt == "jpeg":
        exif = Image.Exif()
        exif[0x010E] = element.decode("latin-1", errors="replace")  # ImageDescription
        Image.new("RGB", (16, 16), (1, 2, 3)).save(path, "JPEG", exif=exif)
    else:
        path.write_bytes(
            _png_minimal_with([(b"tEXt", b"Description\x00" + element), (b"prVt", element)])
        )


# --- Tests --------------------------------------------------------------------


def test_same_manifest_roundtrips_and_verifies_in_both_formats(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """The identical canonical manifest must extract and verify from either
    container with the same canonical hash."""
    hashes = set()
    for fmt in FORMATS:
        path = tmp_path / f"same.{fmt}"
        if fmt == "jpeg":
            Image.new("RGB", (24, 24), (12, 34, 56)).save(path, "JPEG")
        else:
            Image.new("RGBA", (24, 24), (12, 34, 56, 255)).save(path, "PNG")
        handler = _handler(fmt)
        handler.embed(path, sample_manifest)
        extracted = handler.extract(path)
        assert extracted.canonical_hash == sample_manifest.canonical_hash
        assert extracted.run.steps[0].prompt == "hello"
        assert handler.verify(path)
        hashes.add(extracted.canonical_hash)
    assert len(hashes) == 1


@pytest.mark.parametrize("fmt", FORMATS)
def test_a1_reembed_rich_third_party_image_keeps_one_own_manifest(
    tmp_path: Path, fmt: str, sample_manifest: Manifest
) -> None:
    """A1: two embeds into an image with third-party metadata leave exactly
    one genblaze record and one <mf:manifest> marker; all third-party bytes
    remain; extraction returns the second manifest."""
    path = _rich_base(tmp_path, fmt)
    original = path.read_bytes()
    first = sample_manifest
    second = _manifest("second-cross-format")
    handler = _handler(fmt)

    handler.embed(path, first)
    handler.embed(path, second)
    after = path.read_bytes()

    assert _own_count(after, fmt) == 1
    assert after.count(_MF_OPEN) == 1
    for signature in _third_party_signatures(fmt, original):
        assert signature in after, f"{fmt}: third-party signature {signature[:40]!r} lost"
    assert handler.extract(path).canonical_hash == second.canonical_hash


@pytest.mark.parametrize("fmt", FORMATS)
def test_a2_stripping_own_record_after_reembed_equals_original(
    tmp_path: Path, fmt: str, sample_manifest: Manifest
) -> None:
    """A2: removing the tool's own record(s) from a twice-embedded rich image
    yields the pre-embed bytes exactly, for both containers."""
    path = _rich_base(tmp_path, fmt)
    original = path.read_bytes()
    handler = _handler(fmt)

    handler.embed(path, sample_manifest)
    handler.embed(path, _manifest("strip-me-not"))
    after = path.read_bytes()

    assert _own_count(after, fmt) == 1
    assert _strip_own(after, fmt) == original


@pytest.mark.parametrize("fmt", FORMATS)
def test_a3_insertion_position_constraint(tmp_path: Path, fmt: str) -> None:
    """A3: JPEG order is APP0, EXIF APP1, then the tool XMP APP1; PNG the
    tool iTXt is the first chunk after IHDR."""
    path = tmp_path / f"position.{fmt}"
    if fmt == "jpeg":
        exif = Image.Exif()
        exif[0x010F] = "Cam"
        Image.new("RGB", (16, 16)).save(path, "JPEG", exif=exif)
    else:
        path.write_bytes(_png_minimal_with([(b"pHYs", struct.pack(">IIB", 1, 1, 1))]))

    _handler(fmt).embed(path, _manifest("position"))
    data = path.read_bytes()

    if fmt == "jpeg":
        markers = _jpeg_markers(data)
        assert markers[0] == 0xE0  # JFIF APP0 immediately after SOI
        assert markers[1] == 0xE1
        # Second APP1 must be the EXIF segment.
        segs = _jpeg_header_segments(data)
        assert data[segs[1][0] + 4 : segs[1][0] + 10] == b"Exif\x00\x00"
        assert _jpeg_is_own(data, *segs[2])
    else:
        types = _png_types(data)
        assert types[0] == b"IHDR"
        assert types[1] == b"iTXt"
        assert _png_is_own(_png_chunks(data)[1][2])


@pytest.mark.parametrize("fmt", FORMATS)
def test_a4_forged_manifest_in_other_metadata_does_not_shadow(
    tmp_path: Path, fmt: str, sample_manifest: Manifest
) -> None:
    """A4: a decoy <mf:manifest> in EXIF ImageDescription (JPEG) or in
    tEXt/private chunks (PNG) is ignored; the real embedded manifest wins."""
    path = tmp_path / f"forged.{fmt}"
    _plant_forgery(path, fmt, _manifest("planted-decoy"))

    _handler(fmt).embed(path, sample_manifest)
    extracted = _handler(fmt).extract(path)
    assert extracted.canonical_hash == sample_manifest.canonical_hash
    assert extracted.run.steps[0].prompt == "hello"
