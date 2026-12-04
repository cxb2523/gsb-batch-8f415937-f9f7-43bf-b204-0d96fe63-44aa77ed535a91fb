"""Tests for PNG media handler."""

import struct
import zlib
from pathlib import Path

import pytest
from genblaze_core.exceptions import EmbeddingError
from genblaze_core.media.png import (
    ITXT_KEY,
    PngHandler,
    _build_manifest_itxt,
)
from genblaze_core.models import Asset, Manifest
from genblaze_core.models.enums import PromptVisibility, StepStatus
from genblaze_core.models.run import Run
from genblaze_core.models.step import Step
from PIL import Image


def test_embed_and_extract(tmp_png: Path, sample_manifest: Manifest) -> None:
    handler = PngHandler()
    handler.embed(tmp_png, sample_manifest)

    extracted = handler.extract(tmp_png)
    assert extracted.canonical_hash == sample_manifest.canonical_hash
    assert extracted.run.steps[0].prompt == "hello"


def test_embed_and_extract_accept_str_path(tmp_png: Path, sample_manifest: Manifest) -> None:
    """PNG routes through the shared read_media_bytes() helper (base.py), so
    the str-coercion fix for #225 must cover it too, not just Mp4Handler."""
    handler = PngHandler()
    embed_result = handler.embed(str(tmp_png), sample_manifest)
    # embed() defaults output=source when no output= override is given —
    # must still return Path, not the raw str the caller passed (#225).
    assert isinstance(embed_result, Path)

    extracted = handler.extract(str(tmp_png))
    assert extracted.canonical_hash == sample_manifest.canonical_hash


def test_extract_uses_parse_manifest_invariants(tmp_png: Path) -> None:
    step = Step(
        provider="test",
        model="test-model",
        prompt="secret",
        prompt_visibility=PromptVisibility.ENCRYPTED,
        status=StepStatus.SUCCEEDED,
    )
    manifest = Manifest.from_run(Run(name="encrypted", steps=[step]))
    handler = PngHandler()
    handler.embed(tmp_png, manifest)

    with pytest.raises(EmbeddingError, match="encrypted"):
        handler.extract(tmp_png)


def test_embed_rejects_read_only_schema_version(tmp_png: Path) -> None:
    step = Step(
        provider="test",
        model="test-model",
        status=StepStatus.SUCCEEDED,
        assets=[
            Asset(
                url="https://cdn.example.com/output.png",
                media_type="image/png",
                sha256="a" * 64,
            )
        ],
    )
    manifest = Manifest(run=Run(name="read-only", steps=[step]), schema_version="1.6")
    manifest.compute_hash()

    with pytest.raises(EmbeddingError, match="read-supported only"):
        PngHandler().embed(tmp_png, manifest)


def test_verify(tmp_png: Path, sample_manifest: Manifest) -> None:
    handler = PngHandler()
    handler.embed(tmp_png, sample_manifest)
    assert handler.verify(tmp_png)


def test_extract_no_manifest(tmp_png: Path) -> None:
    handler = PngHandler()
    with pytest.raises(EmbeddingError, match="No genblaze manifest"):
        handler.extract(tmp_png)


def test_embed_to_different_output(tmp_path: Path, sample_manifest: Manifest) -> None:
    src = tmp_path / "src.png"
    out = tmp_path / "out.png"
    Image.new("RGBA", (1, 1)).save(src)

    handler = PngHandler()
    result = handler.embed(src, sample_manifest, output=out)
    assert result == out
    assert handler.verify(out)


def test_capabilities() -> None:
    assert PngHandler.capabilities() == ["image/png"]


def _build_png_with_chunks(extra_chunks: list[tuple[bytes, bytes]]) -> bytes:
    """Construct a minimal valid PNG with caller-supplied chunks inserted between IHDR and IEND."""
    import struct
    import zlib

    sig = b"\x89PNG\r\n\x1a\n"

    def chunk(ctype: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + ctype
            + payload
            + struct.pack(">I", zlib.crc32(ctype + payload) & 0xFFFFFFFF)
        )

    # 1x1 RGB image, bit depth 8, color type 2 (RGB), default compression/filter/interlace.
    ihdr_payload = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)
    # Single IDAT for a 1x1 RGB white pixel: zlib-compress filter byte 0 + 3 bytes.
    raw = b"\x00\xff\xff\xff"
    idat_payload = zlib.compress(raw)

    out = sig + chunk(b"IHDR", ihdr_payload)
    for ctype, payload in extra_chunks:
        out += chunk(ctype, payload)
    out += chunk(b"IDAT", idat_payload)
    out += chunk(b"IEND", b"")
    return out


def test_png_preserves_phys_chunk(tmp_path: Path, sample_manifest: Manifest) -> None:
    """pHYs (pixel density) chunk must survive embed → extract round trip."""
    import struct

    src = tmp_path / "phys.png"
    phys_payload = struct.pack(">IIB", 2835, 2835, 1)  # 72 dpi × 72 dpi, units=meter
    src.write_bytes(_build_png_with_chunks([(b"pHYs", phys_payload)]))

    PngHandler().embed(src, sample_manifest)

    # Walk the embedded file's chunks and confirm pHYs is still there with identical bytes.
    after = src.read_bytes()
    assert b"pHYs" in after
    pos = after.find(b"pHYs")
    after_payload = after[pos + 4 : pos + 4 + 9]  # 4-byte type + 9-byte payload
    assert after_payload == phys_payload, "pHYs payload corrupted by embed"


def test_png_preserves_gama_and_chrm(tmp_path: Path, sample_manifest: Manifest) -> None:
    """gAMA and cHRM color-management chunks must survive embed."""
    import struct

    src = tmp_path / "color.png"
    gama_payload = struct.pack(">I", 45455)  # gamma 0.45455 × 100000
    chrm_payload = struct.pack(
        ">IIIIIIII",
        31270,
        32900,  # white point
        64000,
        33000,  # red
        30000,
        60000,  # green
        15000,
        6000,  # blue
    )
    src.write_bytes(_build_png_with_chunks([(b"gAMA", gama_payload), (b"cHRM", chrm_payload)]))

    PngHandler().embed(src, sample_manifest)
    after = src.read_bytes()

    gpos = after.find(b"gAMA")
    assert gpos != -1
    assert after[gpos + 4 : gpos + 4 + 4] == gama_payload

    cpos = after.find(b"cHRM")
    assert cpos != -1
    assert after[cpos + 4 : cpos + 4 + 32] == chrm_payload


def test_png_preserves_private_chunk(tmp_path: Path, sample_manifest: Manifest) -> None:
    """Private/custom chunks (lowercase 4th char = ancillary, uppercase 1st = public)
    must round-trip — Pillow's saver would have dropped this entirely."""
    src = tmp_path / "private.png"
    private_payload = b"opaque tool-specific blob"
    src.write_bytes(_build_png_with_chunks([(b"prVt", private_payload)]))

    PngHandler().embed(src, sample_manifest)
    after = src.read_bytes()
    assert b"prVt" in after
    pos = after.find(b"prVt")
    assert after[pos + 4 : pos + 4 + len(private_payload)] == private_payload


def test_png_replaces_existing_genblaze_itxt(tmp_path: Path, sample_manifest: Manifest) -> None:
    """Re-embedding must not duplicate the genblaze iTXt chunk."""
    src = tmp_path / "replace.png"
    Image.new("RGBA", (1, 1)).save(src)

    handler = PngHandler()
    handler.embed(src, sample_manifest)
    handler.embed(src, sample_manifest)
    handler.embed(src, sample_manifest)

    after = src.read_bytes()
    assert after.count(b"genblaze:manifest") == 1, "iTXt duplicated on re-embed"
    assert handler.verify(src)


def test_png_rejects_non_png_signature(tmp_path: Path, sample_manifest: Manifest) -> None:
    """Bad signature must surface a clear error, not a confusing downstream failure."""
    bad = tmp_path / "fake.png"
    bad.write_bytes(b"not a png file")
    with pytest.raises(EmbeddingError, match="signature mismatch|valid PNG"):
        PngHandler().embed(bad, sample_manifest)
    with pytest.raises(EmbeddingError, match="signature mismatch|valid PNG"):
        PngHandler().extract(bad)


def test_png_rejects_oversized_itxt_payload(tmp_path: Path, sample_manifest: Manifest) -> None:
    """A hostile PNG with a multi-MB iTXt payload must be rejected before slicing."""
    import struct
    import zlib

    from genblaze_core._utils import MAX_MANIFEST_BYTES

    sig = b"\x89PNG\r\n\x1a\n"
    ihdr_payload = struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0)

    def chunk(ctype: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + ctype
            + payload
            + struct.pack(">I", zlib.crc32(ctype + payload) & 0xFFFFFFFF)
        )

    # Construct an iTXt with our keyword and a payload that exceeds the cap.
    oversized_text = b"x" * (MAX_MANIFEST_BYTES + 1024)
    itxt_body = b"genblaze:manifest\x00\x00\x00\x00\x00" + oversized_text
    src = tmp_path / "oversized.png"
    src.write_bytes(
        sig + chunk(b"IHDR", ihdr_payload) + chunk(b"iTXt", itxt_body) + chunk(b"IEND", b"")
    )
    with pytest.raises(EmbeddingError, match="exceeds size limit"):
        PngHandler().extract(src)


# --- Ownership parity with the JPEG XMP path (A1–A6) -------------------------
# These parsers walk PNG chunks independently of the production walker so a
# bug in the handler's own chunk logic can't mask itself.

_PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
_MF_OPEN = b"<mf:manifest>"
_MF_CLOSE = b"</mf:manifest>"
_ITXT_KEY_BYTES = ITXT_KEY.encode("latin-1")
# Exact body fingerprint of a chunk _build_manifest_itxt writes.
_OWN_ITXT_PREFIX = _ITXT_KEY_BYTES + b"\x00" * 5 + _MF_OPEN


def _png_chunks(data: bytes) -> list[tuple[int, bytes, bytes]]:
    """Return ``(start, chunk_type, verbatim_chunk_bytes)`` for every chunk."""
    assert data[: len(_PNG_SIGNATURE)] == _PNG_SIGNATURE
    out: list[tuple[int, bytes, bytes]] = []
    pos = len(_PNG_SIGNATURE)
    while pos < len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        end = pos + 12 + length
        assert end <= len(data)
        out.append((pos, ctype, data[pos:end]))
        pos = end
    return out


def _is_own_itxt_raw(raw: bytes) -> bool:
    """Independent ownership check: exact tool envelope, not just keyword."""
    if raw[4:8] != b"iTXt":
        return False
    body = raw[8:-4]  # strip 4-byte length, 4-byte type, 4-byte CRC
    return body.startswith(_OWN_ITXT_PREFIX) and body.endswith(_MF_CLOSE)


def _own_itxt_chunks(data: bytes) -> list[bytes]:
    return [raw for _, _, raw in _png_chunks(data) if _is_own_itxt_raw(raw)]


def _strip_own_itxt(data: bytes) -> bytes:
    """Remove every genblaze-owned iTXt chunk; keep all other bytes verbatim."""
    return _PNG_SIGNATURE + b"".join(
        raw for _, _, raw in _png_chunks(data) if not _is_own_itxt_raw(raw)
    )


def _png_chunk(ctype: bytes, payload: bytes) -> bytes:
    return (
        struct.pack(">I", len(payload))
        + ctype
        + payload
        + struct.pack(">I", zlib.crc32(ctype + payload) & 0xFFFFFFFF)
    )


def _third_party_same_keyword_itxt(text: bytes = b"ThirdPartyTool metadata v1") -> bytes:
    """A well-formed uncompressed iTXt that uses our keyword but was not
    written by genblaze (different text/envelope)."""
    body = _ITXT_KEY_BYTES + b"\x00\x00\x00\x00\x00" + text
    return _png_chunk(b"iTXt", body)


def _other_manifest(prompt: str) -> Manifest:
    return Manifest.from_run(Run(steps=[Step(provider="test", model="m", prompt=prompt)]))


def test_png_manifest_envelope_bytes_are_pinned() -> None:
    """The ownership predicate matches the exact envelope this writer emits,
    so the layout (fixed iTXt header + mf tags) must never drift silently."""
    chunk = _build_manifest_itxt('{"a":"<&>"}')
    body = chunk[8:-4]
    assert body == (
        _ITXT_KEY_BYTES + b"\x00" * 5 + _MF_OPEN + b'{"a":"&lt;&amp;&gt;"}' + _MF_CLOSE
    )
    assert _is_own_itxt_raw(chunk)


def test_png_embed_is_byte_preserving(tmp_path: Path, sample_manifest: Manifest) -> None:
    """A2: stripping the embedded own chunk recovers the exact original PNG."""
    src = tmp_path / "photo.png"
    Image.effect_noise((48, 48), 40).convert("RGB").save(src, "PNG")
    original = src.read_bytes()

    PngHandler().embed(src, sample_manifest)
    after = src.read_bytes()

    assert after != original
    assert len(_own_itxt_chunks(after)) == 1
    assert _strip_own_itxt(after) == original
    assert PngHandler().extract(src).canonical_hash == sample_manifest.canonical_hash


def test_png_reembed_strips_to_original_after_second_manifest(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A1/A2: two embeds with different manifests leave exactly one own chunk
    and stripping it yields the pre-embed bytes."""
    src = tmp_path / "twice.png"
    Image.new("RGBA", (16, 16), (10, 20, 30, 255)).save(src)
    original = src.read_bytes()
    second = _other_manifest("second")

    handler = PngHandler()
    handler.embed(src, sample_manifest)
    handler.embed(src, second)
    after = src.read_bytes()

    assert len(_own_itxt_chunks(after)) == 1
    assert after.count(_MF_OPEN) == 1
    assert _strip_own_itxt(after) == original
    assert handler.extract(src).canonical_hash == second.canonical_hash


def test_png_itxt_is_inserted_immediately_after_ihdr(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A3: the tool iTXt is the first chunk after IHDR even when ancillary
    chunks (pHYs etc.) already follow IHDR."""
    import struct as _struct

    phys = _struct.pack(">IIB", 2835, 2835, 1)
    src = tmp_path / "order.png"
    src.write_bytes(_build_png_with_chunks([(b"pHYs", phys), (b"tEXt", b"Comment\x00x")]))

    PngHandler().embed(src, sample_manifest)
    types = [ctype for _, ctype, _ in _png_chunks(src.read_bytes())]

    assert types[0] == b"IHDR"
    assert types[1] == b"iTXt"
    assert _is_own_itxt_raw(_png_chunks(src.read_bytes())[1][2])
    assert b"pHYs" in types and types.index(b"pHYs") == 2


def test_png_reembed_keeps_third_party_same_keyword_itxt(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A1: a third-party iTXt using the same keyword is preserved verbatim
    across two embeds; only the genblaze-owned record is replaced and the
    second manifest is what extraction returns."""
    third_itxt = _third_party_same_keyword_itxt(b"ThirdPartyTool metadata v1")
    comment_text = b"Comment\x00written by another tool"
    src = tmp_path / "thirdparty.png"
    src.write_bytes(
        _build_png_with_chunks(
            [
                (b"iTXt", third_itxt[8:-4]),  # same keyword, third-party text
                (b"tEXt", comment_text),
                (b"prVt", b"private-blob-\x00\xff"),
            ]
        )
    )
    original = src.read_bytes()
    second = _other_manifest("second")

    handler = PngHandler()
    handler.embed(src, sample_manifest)
    handler.embed(src, second)
    after = src.read_bytes()
    chunks = _png_chunks(after)

    # Exactly one genblaze-owned record; the marker itself appears once
    # (the preserved third-party block carries no <mf:manifest>).
    assert len(_own_itxt_chunks(after)) == 1
    assert after.count(_MF_OPEN) == 1
    # The third-party same-keyword chunk survives byte-for-byte, in position
    # right after the freshly inserted own chunk.
    assert third_itxt in after
    assert b"ThirdPartyTool metadata v1" in after
    third_pos = next(i for i, (_, ct, raw) in enumerate(chunks) if raw == third_itxt)
    assert chunks[third_pos - 1][1] == b"iTXt"
    assert _is_own_itxt_raw(chunks[third_pos - 1][2])
    # Other third-party chunks survive too.
    assert comment_text in after
    assert b"private-blob-\x00\xff" in after
    # Removing the one own chunk reproduces the file before any embed.
    assert _strip_own_itxt(after) == original
    # Newly written manifest wins on extraction.
    assert handler.extract(src).canonical_hash == second.canonical_hash


def test_png_reembed_keeps_merged_third_party_itxt_and_own_wins(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A5 (PNG analog of the JPEG merged-packet case): a third-party chunk
    that merged our manifest with its own properties is not own-envelope,
    so re-embed keeps it; the fresh own chunk wins extraction."""
    own_chunk = _build_manifest_itxt(sample_manifest.to_canonical_json())
    merged_body = own_chunk[8:-4].replace(
        _MF_OPEN, b"<dc:creator>Alice</dc:creator>" + _MF_OPEN, 1
    )
    merged_chunk = _png_chunk(b"iTXt", merged_body)
    assert not _is_own_itxt_raw(merged_chunk), "merged block must not look own"

    src = tmp_path / "merged.png"
    src.write_bytes(_build_png_with_chunks([(b"iTXt", merged_body)]))

    # With only the merged candidate present, extraction returns its manifest
    # (first/only tag-bearing iTXt fallback).
    assert PngHandler().extract(src).canonical_hash == sample_manifest.canonical_hash

    second = _other_manifest("second")
    PngHandler().embed(src, second)
    after = src.read_bytes()

    assert merged_chunk in after, "merged third-party chunk was dropped"
    assert b"<dc:creator>Alice</dc:creator>" in after
    assert len(_own_itxt_chunks(after)) == 1
    assert PngHandler().extract(src).canonical_hash == second.canonical_hash


def test_png_extract_prefers_own_chunk_even_when_it_comes_last(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A5: with a third-party tag-bearing iTXt first and the tool's own chunk
    last, the own manifest wins regardless of chunk order."""
    third = _other_manifest("third-party-candidate")
    third_body = (
        _ITXT_KEY_BYTES
        + b"\x00" * 5
        + b"<x:tool>third</x:tool>"
        + _MF_OPEN
        + third.to_canonical_json().encode("utf-8").replace(b"<", b"&lt;")
        + _MF_CLOSE
    )
    own_chunk = _build_manifest_itxt(sample_manifest.to_canonical_json())

    src = tmp_path / "priority.png"
    src.write_bytes(_build_png_with_chunks([(b"iTXt", third_body), (b"iTXt", own_chunk[8:-4])]))

    extracted = PngHandler().extract(src)
    assert extracted.canonical_hash == sample_manifest.canonical_hash
    assert extracted.run.steps[0].prompt == "hello"


def test_png_extract_falls_back_to_first_tag_bearing_itxt(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A5: no own chunk but two tag-bearing iTXt candidates -> first wins."""
    first = _other_manifest("first-candidate")
    second = _other_manifest("second-candidate")

    def candidate(manifest: Manifest, extra: bytes = b"") -> bytes:
        body = (
            _ITXT_KEY_BYTES
            + b"\x00" * 5
            + extra
            + _MF_OPEN
            + manifest.to_canonical_json().encode("utf-8")
            + _MF_CLOSE
        )
        return body

    src = tmp_path / "fallback.png"
    src.write_bytes(
        _build_png_with_chunks(
            [
                (b"iTXt", candidate(first, b"<tool>a</tool>")),
                (b"iTXt", candidate(second, b"<tool>b</tool>")),
            ]
        )
    )
    assert PngHandler().extract(src).canonical_hash == first.canonical_hash


def test_png_extract_ignores_manifest_planted_in_other_chunks(
    tmp_path: Path, sample_manifest: Manifest
) -> None:
    """A4: a ``<mf:manifest>`` planted in tEXt/private chunks (not iTXt)
    must not shadow the real iTXt manifest."""
    planted = _other_manifest("planted")
    planted_element = _MF_OPEN + planted.to_canonical_json().encode("utf-8") + _MF_CLOSE

    src = tmp_path / "planted.png"
    src.write_bytes(
        _build_png_with_chunks(
            [
                (b"tEXt", b"Description\x00" + planted_element),
                (b"prVt", planted_element),
            ]
        )
    )

    # The planted markers live outside iTXt, so without a real record there
    # is no genblaze manifest to extract.
    with pytest.raises(EmbeddingError, match="No genblaze manifest"):
        PngHandler().extract(src)

    PngHandler().embed(src, sample_manifest)
    assert PngHandler().extract(src).canonical_hash == sample_manifest.canonical_hash


@pytest.mark.parametrize(
    ("body", "match"),
    [
        # Well-formed iTXt with our keyword but no manifest element at all.
        (_ITXT_KEY_BYTES + b"\x00" * 5 + b"just some text", "No genblaze manifest"),
        # Opening tag without a closing tag.
        (_ITXT_KEY_BYTES + b"\x00" * 5 + _MF_OPEN + b'{"run":{', "unterminated"),
        # Manifest content that is not valid UTF-8.
        (
            _ITXT_KEY_BYTES + b"\x00" * 5 + _MF_OPEN + b"\xff\xfe" + _MF_CLOSE,
            "not UTF-8",
        ),
        # Closing tag missing after content.
        (
            _ITXT_KEY_BYTES + b"\x00" * 5 + _MF_OPEN + b'{"schema_version":"1.5"}',
            "unterminated",
        ),
    ],
)
def test_png_extract_rejects_malformed_manifest_itxt(
    tmp_path: Path, body: bytes, match: str
) -> None:
    """A6: missing/unterminated/non-UTF-8 iTXt manifests raise the same
    EmbeddingError semantics as the JPEG XMP path."""
    src = tmp_path / "bad_itxt.png"
    src.write_bytes(_build_png_with_chunks([(b"iTXt", body)]))
    with pytest.raises(EmbeddingError, match=match):
        PngHandler().extract(src)


def test_png_extract_rejects_oversized_manifest_content(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A6: the content-size guard inside manifest decoding also fires."""
    from genblaze_core.media import png as png_module

    monkeypatch.setattr(png_module, "MAX_MANIFEST_BYTES", 64)
    big = _other_manifest("x" * 200)
    body = (
        _ITXT_KEY_BYTES
        + b"\x00" * 5
        + _MF_OPEN
        + big.to_canonical_json().encode("utf-8")
        + _MF_CLOSE
    )
    src = tmp_path / "big.png"
    src.write_bytes(_build_png_with_chunks([(b"iTXt", body)]))
    with pytest.raises(EmbeddingError, match="size limit"):
        PngHandler().extract(src)
