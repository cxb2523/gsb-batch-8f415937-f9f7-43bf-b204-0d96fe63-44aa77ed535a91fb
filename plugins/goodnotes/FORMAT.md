# Notebook Archive Format — Reverse-Engineered Specification

*Derived from one sample (`Unbenanntes_Notizbuch.zip`, schema version 31, written 2026-03-17, locale `de_DE`).
The layout matches the GoodNotes `.goodnotes` notebook export.*

**Confidence markers used throughout**

| Mark | Meaning |
|---|---|
| ✅ | Confirmed: consistent across every sample record and/or verified by rendering |
| 🟡 | Likely: fits the data, but only a few samples or plausible alternatives exist |
| ❓ | Unknown: structure known, meaning not determined |

Everything marked ✅ was validated by a reference reader (`notebook_reader.py`) that parses the whole sample with
zero leftover bytes and renders legible pages (handwriting matches the app's own recognition index).

---

## 1. Overview

A notebook is a **ZIP archive** (Deflate) containing:

```
schema.pb                 format/schema version
index.events.pb           document-level operation log (notebook, pages, templates, attachments, …)
index.notes.pb            id → path index of page-content files
index.attachments.pb      id → path index of binary attachments
index.search.pb           id → path index of search/recognition files
thumbnail.jpg             cover thumbnail (JPEG, here 353×499, first page)
notes/<UUID>              page content: element log for one page (may be 0 bytes = blank page)
attachments/<UUID>        raw files: JPEG images, PDFs (backgrounds, imported PDFs)
search/<UUID>             handwriting-recognition + typed-text search index per page / attachment
```

Nothing in the archive is plain JSON/XML. The building blocks are:

1. **Protocol Buffers** (proto3 wire format, no schema shipped) — §2.1
2. **Length-delimited protobuf streams** — §2.2
3. **Apple LZ4 block framing** (`bv41` … `bv4$`) — §2.3
4. **tpl binary images** (the C *tpl* serialization library) for stroke geometry — §2.4

All UUIDs are stored as **36-char uppercase strings** with hyphens (one exception: author ids in sticky notes are lowercase).

The data model is **CRDT-like**: objects are append-only records with per-object/per-property version stamps,
deletions are tombstones, and ordering uses fractional-index strings and z-order keys.

---

## 2. Encoding primitives

### 2.1 Protobuf conventions ✅

Standard protobuf wire format (little-endian). Wire types seen: 0 (varint), 1 (64-bit), 2 (length-delimited), 5 (32-bit).
Proto3 semantics apply: **default values (0, 0.0, empty) are omitted**, so readers must default missing fields.

Recurring message shapes (names are mine):

```proto
message Point   { float x = 1; float y = 2; }                     // 32-bit floats
message Size    { float w = 1; float h = 2; }
message Rect    { Point origin = 1; Size size = 2; }               // origin = top-left
message RGBA    { float r = 1; float g = 2; float b = 3; float a = 4; }   // 0..1, omitted = 0
message Stamp   { uint32 counter = 1; uint32 nonce = 2; }          // version stamp
message Lww<T>  { T value = 1; Stamp stamp = 2; }                  // last-writer-wins register
message ZKey    { uint32 index = 1; uint32 nonce = 2; uint32 sub = 3; }   // z-order key
```

- **Stamp** ✅: `counter` is a small modification counter (1 on creation, increases on edits), `nonce` is a random
  32-bit value used as tie-breaker. Appears on nearly every object and LWW property.
- **Colors**: beware omitted zeros — opaque black is encoded as just `{a: 1.0}`.
- **Timestamps** ✅: `double` (wire type 1), **milliseconds since Unix epoch** (e.g. `1773772745129.533` = 2026-03-17 18:39:05 UTC).
- **Sentinel** 🟡: `-404` (as float or as int64 varint `18446744073709551212`) means "unset" in rich-text attributes.

### 2.2 Length-delimited streams ✅

`index.*.pb` and `notes/*` are a concatenation of records, each `varint length` + `protobuf message`:

```
repeat { varint N ; N bytes protobuf }
```

`schema.pb` and `search/*` are **single** protobuf messages (no length prefix).

### 2.3 `bv41` compressed blocks ✅

Apple Compression framework LZ4 stream (`COMPRESSION_LZ4`). Sequence of blocks, little-endian:

| Magic | Layout | Meaning |
|---|---|---|
| `bv41` | `u32 decompressed_size`, `u32 compressed_size`, `compressed_size` bytes | LZ4 **raw block** (no LZ4 frame header) |
| `bv4-` | `u32 size`, `size` bytes | stored/uncompressed block |
| `bv4$` | — | end of stream (mandatory) |

Decode e.g. with Python `lz4.block.decompress(data, uncompressed_size=N)`. In the sample, every payload is one `bv41` block + `bv4$`.
Used for stroke geometry (§6.2) and rich text (§6.6).

### 2.4 tpl images ✅

Stroke geometry (after `bv41` decompression) is a *tpl* image:

```
"tpl"            3 bytes magic
u8   flags       (0 = little-endian)
u32  total_len   total image length incl. header
char fmt[]       NUL-terminated format string, e.g. "vuA(v)A(S(uu))A(S(uuuu))vA(f)"
...  data        values in format order
```

Format characters seen: `v` = u16, `u` = u32, `f` = float, `A(…)` = array (`u32 count`, then `count` elements),
`S(…)` = struct (fields inline). Arrays are serialized inline in order (no separate sections).

**Important:** floating-point geometry is stored in `u` slots as **raw IEEE-754 float32 bit patterns** —
reinterpret each `u32` as `float32`.

---

## 3. Archive-level files

### 3.1 `schema.pb` ✅
Single message `{ uint32 schema_version = 1; }`. Sample: `08 1F` → **31**.
Individual records also carry the schema version that wrote them (24, 25, 31 seen) — readers should accept older records.

### 3.2 `index.notes.pb`, `index.attachments.pb`, `index.search.pb` ✅
Delimited streams of:

```proto
message IndexEntry {
  string id   = 1;   // UUID
  string path = 2;   // "notes/<id>", "attachments/<id>", "search/<id>"
  uint32 kind = 3;   // search index only: 1 = attachment (PDF) index; absent = page-content index  🟡
}
```

The listed path is authoritative; files are named by id.

### 3.3 `thumbnail.jpg` ✅
JPEG preview of the first page (353×499 in the sample).

---

## 4. `index.events.pb` — document operation log

Delimited stream of `Event` records. Each record has the target object id in field 1 and exactly **one** payload field whose
**field number is the event type** (a oneof):

```proto
message Event {
  string target_id = 1;
  oneof payload { Notebook 30; Attachment 6; Template 2; Page 54; PageModified 102;
                  AttachmentIndexed 103; PageRecognized 104; RecognitionRequest 105; LastViewedPage 10; }
}
```

Every payload also carries a common trailer, but **the field numbers vary per type**:

| Trailer item | Meaning | Notes |
|---|---|---|
| `double created` (always field 10) | creation time, ms since epoch ✅ | |
| `string event_id` (always field 11) | random UUID of this event ✅ | |
| `uint64 device_id` | id of the writing device/installation ✅ (constant `7838106756393782512` in sample) | |
| `uint64 sequence` | per-device monotonic counter ✅ (`1757415976677`, `…678`, …) | |
| `uint32 schema` | schema version that wrote the record ✅ | |

Per-type trailer positions (device, sequence, schema): Notebook 13/14/20 · Attachment 14/15/16 · Template 15/16/21 ·
Page 13/14/15 · PageModified 13/14/15 · AttachmentIndexed 18/19/20 · PageRecognized 17/18/19 · RecognitionRequest 13/14/15 · LastViewedPage 13/14/15.

Events are appended in time order; later events for the same target supersede/extend earlier ones (LWW by stamp).

### 4.1 Type 30 — Notebook ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | notebook id |
| 2 | Lww\<string\> | **title** (`"Unbenanntes Notizbuch"`) |
| 3 | Lww\<string\> | ❓ reference id (`5A53E89E…`; same as field 7) — likely cover template/style id 🟡 |
| 6 | Lww\<string\> | ❓ `"P"` (possibly portrait/paper orientation) |
| 7 | Lww\<string\> | ❓ same id as field 3 |
| 9 | string | locale (`de_DE`) |
| 10, 11, 13, 14, 20 | trailer | |
| 17, 18 | bytes | ❓ empty |
| 19 | `{2: Stamp}` | ❓ LWW register with no value |

### 4.2 Type 6 — Attachment registration ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | attachment id (= file name in `attachments/`) |
| 2 | string | same id (🟡 content/file id, may differ from logical id after copies) |
| 5 | uint64 | **file size in bytes** (matches file exactly) |
| 6 | string | notebook id |
| 12 | `{1:1, 2:1}` or empty | ❓ present as `{1:1,2:1}` on template PDFs, empty on user content 🟡 = "is template/background" |

The file type is not declared; sniff magic bytes (`%PDF`, JPEG `FF D8`).

### 4.3 Type 2 — Paper template ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | notebook id |
| 2 | string | template id |
| 4 | string | attachment id of the **background PDF** |
| 5 | uint32 | ✅ **page of the background PDF** (1-based; 14 in a notebook made from an imported 30-page PDF, 1 for paper templates) |
| 6 | uint32 | ❓ 1 |
| 7 | double | **line spacing** (29.333 = 16 pt × 11/6), lined paper only |
| 8 | Size | **page size in page units** (1091.35 × 1543.46 for A4) |
| 9 | string | template name, `"<UUID>_a4_1_2 - White"` |
| 12 | `{1: double, 2: Stamp}` | LWW copy of line spacing |
| 13, 17 | `{1: uint32, 2: Stamp}` | ❓ LWW small ints (value 1) |
| 18 | message | 🟡 ruling layout: `1` = Rect content area (origin 44,58.67 size 1003.35×1426.13 = 24/32 pt margins), `2` = float 28.42 ❓, `3` = float 0.917 (🟡 line thickness 0.5 pt), `5` = 1 ❓ |
| 19 | `{2: Stamp}` | ❓ |

**Coordinate system** ✅: origin top-left, y down. **1 page unit = 6/11 PDF point** (page units = PDF pt × 11/6 ≈ 1.8333).
The A4 template PDFs have MediaBox 595.28×841.89 pt → 1091.35×1543.46 units. Template PDFs are drawn stretched to the page size.

### 4.4 Type 54 — Page ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | notebook id |
| 2 | string | **page id** |
| 3 | Lww\<string\> | **template id** (→ Type 2) |
| 4 | Lww\<string\> | **order key** — fractional index string; pages sort by **byte-wise ascending** key (`"4kqhz1" < "4kqhz2" < "Axz6b" < "FJ_Cv" < "KoJsy"`) |
| 10, 11, 13–15 | trailer | |
| 17 | `{1: {2: {1: RGBA, 2: RGBA}}, 2: Stamp}` | 🟡 paper colors: first = ruling/line color (0.867 grey), second = paper background (white) |

**Page id → content file** ✅: the page's element log lives in `notes/<content_id>` where
`content_id = page_id + 1` interpreted as a 128-bit integer (e.g. `…090B10` → `…090B11`, `…CDB35` → `…CDB36`).
Confirmed for all 5 pages; the search file for a page is `search/<content_id>`.
For writers: generate the content id this way. 🟡 Behaviour on carry (`…FF`) is unverified — use +1 with carry.

### 4.5 Recognition / bookkeeping events

| Type | Fields | Meaning |
|---|---|---|
| **105** RecognitionRequest | 1 opt. `1`, 2 notebook id, 3 attachment id **or** 4 content id, 5 uint64 content hash, 6 locale | 🟡 search indexing queued for a page/attachment |
| **104** PageRecognized | 1 notebook, 2 content id, 12 content hash, 13 locale, 14 `1`, 15 result UUID | ✅ handwriting search index written; hash matches `search/*` field 12 |
| **103** AttachmentIndexed | 1 attachment id, 2 notebook, 14 `1`, 16 result UUID | 🟡 PDF text index written |
| **102** PageModified | 1 content id, 16 notebook id | 🟡 "page content changed" marker |
| **10** LastViewedPage | 1 notebook, 2 page id, 3 source string (`PagingViewServiceUpdater:<UUID>`) | ✅ UI state: last open page |

A minimal writer can omit 102–105 and 10; the app will re-index.

---

## 5. `notes/<content_id>` — page element log

Delimited stream. Elements come as **pairs: a header record followed by a body record** with the same element id.
(Order of pairs in the file is arbitrary; render order comes from the z-key.) A 0-byte file = blank page.

**Distinguishing records** ✅: a header has fields 8/9/14/16 and field 1 is a 36-char string. A body has exactly one
top-level field whose number is the **element kind**:

| Kind field | Element |
|---|---|
| 7 | Ink stroke (pen, highlighter, recognized line/shape) |
| 1 | Image (raster or PDF) |
| 21 | Shape / text box |
| 22 | Connector / line |
| 20 | Sticky note |

### 5.1 Element header ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | element id |
| 2 | Stamp | element version (matches the body's version field) |
| 3 | uint32 | **1 = deleted (tombstone)** |
| 4 | string | attachment id (images only) |
| 6 | string | element id again (❓ always = field 1) |
| 7 | string | attachment id again (images only) |
| 8 | uint64 | device id |
| 9 | uint64 | creation sequence (roughly follows z-order) |
| 14 | uint32 | ❓ always `5381` (= djb2 hash seed / hash of empty input) |
| 16 | uint32 | schema version |
| 22, 24 | string | 🟡 ids of elements this one is attached to (seen on a connector anchored to a shape) |

### 5.2 Z-order ✅

Each body has a z-key (`ZKey`) — **field 7** for strokes/shapes/connectors/stickies, **field 5** for images —
wrapped as `{1: ZKey}`. Render in ascending `(index, sub, nonce)`.
Elements inserted together as a group (e.g. a pasted sticker) share `index` and use `sub = 1…n`.
Deleted elements may keep the `index` of their replacement (e.g. a stroke split by the eraser).

### 5.3 Deletion ✅
Tombstoned element: header field 3 = 1; stroke bodies additionally get field 14 = 1 and **empty geometry** (width 0, no points).
Readers must skip them; writers that delete should emit the tombstone rather than dropping the record (for sync).

---

## 6. Element bodies

### 6.1 Stroke (kind 7) — common fields

| # | Type | Meaning | |
|---|---|---|---|
| 1 | string | element id | ✅ |
| 2 | bytes | **geometry**: `bv41`→tpl (§6.2); empty geometry if field 9 used | ✅ |
| 3 | uint32 | **tool / geometry variant**: absent(0) → format A; 5 → format B (pressure pen, e.g. fountain); 1 → format C (outlined pen/brush) | 🟡 names |
| 4 | RGBA | color | ✅ |
| 5 | uint32 | **1 = highlighter** (drawn behind/with alpha, alpha 0.5 in sample) | 🟡 |
| 6 | Point | **offset**: add to all geometry coordinates (used by grouped/pasted strokes) | ✅ |
| 7 | `{1: ZKey}` | z-order | ✅ |
| 9 | VectorShape | recognized shape instead of ink (§6.3) | ✅ |
| 10 | string | group id (elements inserted together, e.g. sticker) | ✅ |
| 14 | uint32 | 1 = cleared (deleted) | ✅ |
| 15 | Stamp | element version | ✅ |
| 20 | bytes | ❓ usually empty, occasionally `{1:{}}` | |
| 21 | uint32 | schema version | ✅ |

Coordinates are absolute page units (plus field 6 offset if present).

### 6.2 Stroke geometry (tpl formats)

All formats describe a centerline as **one move-to followed by quadratic Bézier segments**.
`segtypes` is an array of u16: `0` = move-to (first entry), `1` = quad-to; `len(segtypes) = 1 + number of segments`. ✅

#### Format A — `vuA(v)A(S(uu))A(S(uuuu))vA(f)` (schema 24+), `vuA(v)A(S(uu))A(S(uuuu))` (older) ✅

| # | tpl | Meaning |
|---|---|---|
| 0 | v | format version (2 for the long form, 1 for the short) |
| 1 | u→f32 | **stroke width** (e.g. 0.52, 1.559 pen; 5.2–13.5 highlighter) |
| 2 | A(v) | segtypes |
| 3 | A(S(uu)) | start point (x, y) — one entry |
| 4 | A(S(uuuu)) | per segment: control (x, y), end (x, y) |
| 5 | v | ❓ always 1 (long form only) |
| 6 | A(f) | ❓ always empty (probably per-point widths) |

Render: constant-width stroked path, round caps/joins.

#### Format B — `vuA(v)A(S(uuuuu))A(S(uuuuuuuuuuu))A(S(uu))A(v)A(S(uu))A(S(uuuu))A(u)` ✅ (tool 5)

Points have 5 floats: `(x, y, p1, p2, p3)`.

| # | Meaning |
|---|---|
| 0 | v version (1) |
| 1 | base width (f32) |
| 2 | segtypes |
| 3 | start point (5 floats) |
| 4 | per segment: `u32 seed` (❓ random per segment, likely texture/jitter seed), control point (5 floats), end point (5 floats) |
| 5–9 | ❓ always empty arrays |

`p3` varies along the stroke (0.33…0.88) — 🟡 normalized pressure/width factor; `p1` (≈0.128) and `p2` (≈0.81) are nearly constant — ❓ (possibly azimuth/altitude). A good approximation: width = base width × p3-based factor; constant base width also renders legibly.

#### Format C — `vA(v)A(u)A(u)A(v)A(v)A(u)A(u)A(u)A(u)A(v)` ✅ (tool 1)

Centerline **plus a precomputed fill outline** (the outline is what the app renders).

| # | tpl | Meaning |
|---|---|---|
| 0 | v | version (1) |
| 1 | A(v) | segtypes |
| 2 | A(u→f32) | start point: `x, y, w` (+ `k` extra attrs; `k=1` → nib rotation angle) |
| 3 | A(u→f32) | segments, flat: `cx, cy, cw, x, y, w` per segment (+`3k` extra floats per segment when `k>0`) |
| 4 | A(v) | outline commands per segment (Σ = len of #5) |
| 5 | A(v) | **outline path commands** (see below) |
| 6 | A(u→f32) | operands for cmd 0 (move-to): x, y |
| 7 | A(u→f32) | operands for cmd 1 (quad-to): cx, cy, x, y |
| 8 | A(u→f32) | operands for cmd 2 (cubic-to): c1x, c1y, c2x, c2y, x, y |
| 9 | A(u→f32) | operands for arcs: cmd 3 = 5 floats `cx, cy, r, a0, a1`; cmd 6 = 7 floats `cx, cy, rx, ry, a0, a1, rotation` |
| 10 | A(v) | ❓ per-move flags (all 1) |

Outline commands: `0` move-to, `1` quad-to, `2` cubic-to, `3` circular arc, `6` elliptical arc (angles in radians).
Each command consumes operands sequentially from its own array; all operand arrays are consumed exactly. Fill the
resulting path (non-zero rule) with the stroke color. Round-tip pens use cmds 0/2/3; flat/elliptical nibs use 0/1/6.

### 6.3 Vector shape stroke (stroke field 9) ✅

When ink is recognized as a geometric shape, geometry (field 2) is empty and field 9 holds:

| # | Meaning |
|---|---|
| 1 | Line: `{repeated Point 1}` — two endpoints |
| 2 | Triangle/polygon: `{1: Point, 2: Point, 3: Point}` (closed) |
| 5 | ❓ `{2: 1}` |
| 15 | float — line width |

🟡 Other shape kinds (rectangle, ellipse) probably use other field numbers in field 9; not present in the sample.

### 6.4 Image (kind 1) ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | element id |
| 2 | Rect | **frame** on page (top-left + size) |
| 3 | `{1: Point, 2: Size}` | same frame expressed as **center** + size (🟡 rotation pivot) |
| 4 | string | attachment id |
| 5 | `{1: ZKey}` | z-order |
| 6 | uint32 | media type: **1 = raster image (JPEG)**, **3 = PDF** (page 1 of the PDF is placed) |
| 7 | string | ❓ optional source id (seen on the PDF image) |
| 15 | Stamp | version |
| 18 | uint32 | schema |

The image is stretched to the frame. For PDFs, the frame size equals the PDF MediaBox in page units 1:1 in the sample.

### 6.5 Shape / text box (kind 21) ✅

| # | Type | Meaning |
|---|---|---|
| 1 | string | id |
| 2 | uint32 | schema |
| 3 | Stamp | version |
| 7 | `{1: ZKey}` | z-order |
| 9 | uint32 | 🟡 1 = text box (auto-sizing text object) |
| 20 | Transform | `1` = Point **origin (top-left)**, `3` = float scale (1.0); 🟡 `2` = rotation (absent = 0) |
| 21 | Sizing (oneof) | `1` = Size fixed (w, h); `2` = `{w, h, max_h=inf}`; `3` = `{min_w, max_w, min_h, max_h}` auto-size text box (32, 600, 32, inf) |
| 22 | Geometry (oneof) | **`{1:{}}` = rectangle**, **`{2:{}}` = ellipse** (verified by rendering) |
| 30 | Fill | `{1: {1: RGBA}}` solid fill (sample: grey α 0.1, white for text box) |
| 31 | StrokeStyle | `1` float width (3.0), `2` `{1:{}}` ❓ dash/style, `3` `{1: RGBA}` color |
| 32 | RichText | §6.6 |

### 6.6 Rich text (shape field 32, sticky field 31) ✅

```proto
message RichTextRef {
  message Payload { bytes compressed = 2;  /* bv41 → AttributedText wrapper */  fixed64-ish bytes hash = 3; uint32 flag = 4; }
  Payload payload = 1;
  Size    layout_size = 2;            // laid-out text size, when text present
}
// decompressed:
message Wrapper { AttributedText text = 1; }
message AttributedText {
  string text = 1;                    // UTF-8 plain text, e.g. "hier könnte ihre werbung stehen"
  Attrs  default_attrs = 2;           // 3 = RGBA text color; 40/70 = float, 60 = int64 → all -404 = unset ❓ (font size / weight / line height)
  Para   paragraph = 3;               // 1 {1:{}}, 2 {1:-1}, 3 {1:-1,2:-1}, 4 uint32 (2 seen) ❓ alignment/runs
}
```

Field 3 of the payload is an 8-byte value — 🟡 content hash. Per-run formatting (bold, size changes) is not present
in the sample and is therefore not specified.

### 6.7 Connector / line (kind 22) ✅

| # | Meaning |
|---|---|
| 1, 2, 3, 7 | id, schema, version, z-order (as shapes) |
| 20 | **Polyline**: `1` = Endpoint start, `2` = repeated Point intermediate vertices, `3` = Endpoint end |
| 21 | **Curved connector**: `1` = Endpoint start, `2` = Point (🟡 cached resolved position of an anchored endpoint), `3` = Endpoint end, `4` = 1 ❓, `5` = `{2: Point}` **control point** (quadratic; equals the midpoint for straight connectors) |
| 31 | 1 ❓ |
| 32 | StrokeStyle (as shape field 31) |

```proto
message Endpoint { oneof { Point free = 1; Anchor attached = 2; } }
message Anchor   { message Ref { string element_id = 1; } Ref ref = 1; float angle = 2; } // radians (π/2 seen)
```

A connector anchored to a shape also lists the shape id in its header fields 22/24. 🟡 How the anchor angle maps to a
point on the shape outline could not be confirmed (the cached point does not lie exactly on the shape) — use the cached
point (field 21.2) when present.

### 6.8 Sticky note (kind 20) ✅

| # | Meaning |
|---|---|
| 1, 2, 3, 7 | id, schema, version, z-order |
| 20 | Transform (origin top-left, scale) |
| 21 | Sizing `{2: {256, 256, inf}}` |
| 30 | RGBA **note background color** (sample: light green) |
| 31 | RichText (§6.6); text color in default attrs |
| 32 | string author id (lowercase UUID) |
| 33 | string **author display name** (personal data) |
| 40, 41 | uint32 ❓ both 1 |

### 6.9 Text box, older form (kind 8) ✅

Seen in a schema 24 notebook (text typed into a PDF form). The element has **no `ZKey`**: field 7 holds four floats
instead, so order these by the header's creation sequence (field 9).

| # | Type | Meaning |
|---|---|---|
| 1 | string | element id |
| 2 | Rect | **frame** |
| 3 | Rect | **text area**: the frame inset by the padding (field 10) |
| 4 | RGBA | ❓ `{r: 1, a: 1}` |
| 6 | bytes | **text as RTF** (Apple's text system, `\cocoartf`): `\fsN` = font size in half points, where 1 pt = 1 page unit; `\cfN` indexes `\colortbl`; `\slN` line spacing |
| 7, 9 | `{1..4: float}` | ❓ `(1, 1, 1, 0)` |
| 10 | float | padding (10) |
| 15 | Stamp | version |
| 18, 19 | message | ❓ `{2: 5}`, `{4: 0.2}` |
| 20 | string | ❓ `".tb-0"` |
| 27 | uint32 | schema |

Attachments may be registered under a logical id (event 6, field 1) different from their file (event 6, field 2);
`index.attachments.pb` maps the logical id, which templates and images use, to the file path.

---

## 7. `search/<id>` — recognition & search index

Single protobuf message per page (`search/<content_id>`) or attachment (`search/<attachment_id>`).

**Attachment indexes** (PDF) in the sample are the 5-byte stub `04 10 01 1A 00` (length-prefixed `{2: 1, 3: ""}`) —
🟡 "indexed, no text".

**Page index:**

| # | Type | Meaning |
|---|---|---|
| 3 | repeated string | plain text of each text-bearing element (shapes/stickies; empty string if none) |
| 4 | repeated TextLayout | one per entry of field 3 (below) |
| 5 | string | **page id** (not the content id) |
| 6 | repeated Word | recognized handwriting tokens, in reading order |
| 12 | uint64 | content hash (matches events 104.12 / 105.5) ✅ |
| 13 | string | locale |
| 14 | float | ❓ 5.0 |
| 15 | uint32 | ❓ 23101502 (🟡 recognizer version) |
| 16 | uint32 | ❓ 1 |

```proto
message TextLayout {
  repeated WordBox words = 2;  // {1: char offset (default 0), 2: length, 3: Rect in element-local coords}
  Affine transform = 3;        // CGAffineTransform: 1=a 2=b 3=c 4=d 5=tx 6=ty (tx,ty = element origin)
}
message Word {
  Rect   bounds = 1;
  repeated string candidates_a = 3;  bytes scores_a = 4;   // packed float32, one per candidate
  repeated string candidates_b = 5;  bytes scores_b = 6;
  repeated StrokeRef strokes = 7;
  uint32 newline = 8;                // 1 → token is a line break
  bytes  scores_c = 9;  repeated string candidates_c = 10;   // three rankings of the same 5 candidates ❓ which is final
  string locale = 11;
}
message StrokeRef {
  string hash = 1;                   // decimal string, ❓
  Rect   bounds = 2;
  string element_id = 3;             // ✅ id of the stroke element in notes/
  repeated Point samples = 4;        // down-sampled stroke points
  RGBA   color = 5;
  bytes  width = 6;                  // packed float32
}
```

The top candidate of list 3 reads "Hi was geht Redi Hilti Bleistift Hilfe …" for page 2 — consistent with the rendered ink.
A writer may omit `search/*` (and its index entries); the app should regenerate it.

---

## 8. Reading algorithm (summary)

1. Read `schema.pb`; warn if `schema_version` > 31.
2. Replay `index.events.pb`: build notebook (30), templates (2), attachments (6), pages (54). Apply later events/LWW stamps over earlier ones.
3. Sort pages by order key (byte-wise). For each page: template → background PDF + page size; content id = page id + 1.
4. Parse `notes/<content_id>`: pair headers and bodies by id, drop tombstones, sort by z-key.
5. Render: background PDF scaled to page size → elements in z order (strokes via §6.2/§6.3, images, shapes, connectors, stickies).

## 9. Writing — minimum viable notebook (🟡 untested against the app)

- `schema.pb` = `08 1F`.
- Events: one Notebook (30), one Attachment (6) per file incl. template PDFs, one Template (2), one Page (54) per page
  with increasing fractional order keys.
- Per page: `notes/<page_id+1>` with header+body pairs; give every element a fresh UUID, `Stamp{counter:1, nonce:random}`,
  a ZKey with increasing `index`, the device id/sequence fields, and schema 31. Prefer **stroke format A** (simplest).
- Compress geometry/rich text with **LZ4 raw block** wrapped in `bv41`…`bv4$`.
- Fill `index.notes.pb` / `index.attachments.pb`; `index.search.pb`, `search/` and `thumbnail.jpg` can likely be omitted
  or stubbed, but this has not been verified.
- Keep proto3 omission rules (don't write zero values) for byte-compatibility, though readers should tolerate both.

## 10. Open questions

- Meaning of tool ids beyond 0/1/5 and of the format-B point attributes `p1`, `p2`.
- Other recognized-shape kinds in stroke field 9 (rectangle, ellipse, arrow).
- Anchor angle → outline point mapping for connectors.
- Rich-text runs (bold/italic/size/fonts) and the `-404` attribute fields.
- Notebook fields 3/6/7, template fields 5/6/13/17/18.2, header field 14 (`5381`).
- Whether the app accepts archives without `search/*`, `thumbnail.jpg` or bookkeeping events.

A second sample covering more tools (other pens, eraser, lasso transforms, rotated images, formatted text,
multiple PDF pages, password/cover settings) would resolve most of these.
