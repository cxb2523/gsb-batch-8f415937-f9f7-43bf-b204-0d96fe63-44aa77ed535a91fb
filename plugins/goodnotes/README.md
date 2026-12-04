# GoodNotes import

A RedNotes Plus plugin that opens `.goodnotes` notebooks as new, unsaved
notebooks ("Save to library…" keeps them). Drop a file on the window, or
use "Import…" in the sidebar or Quick Open.

The format is undocumented; `FORMAT.md` is a reverse-engineered
description of it, made from one sample notebook.

## Install

Each release has a `RedNotes-Plus_<version>_goodnotes-plugin.zip`. Unzip
it into the plugins folder (Settings → Plugins → "Open plugins folder"),
then turn the plugin on there and confirm.

## Build

```bash
cd plugins/goodnotes
bun run build   # dist/main.js + dist/manifest.json
bun test        # set GOODNOTES_SAMPLE=<file.goodnotes> to read a real notebook too
```

To try a local build, copy `dist/` into the plugins folder as `goodnotes/`.

## What is imported

| GoodNotes | RedNotes |
| --- | --- |
| Page size (132 units per inch) | Scaled by 192/132, so A4 stays A4 |
| Paper template (a PDF) | The page's PDF background, stored once per notebook |
| Pen, constant width | Stroke |
| Pressure pen, outlined pen | Stroke with pressure (`thinning` 0.65) |
| Highlighter | Stroke with its opacity, drawn as a highlighter |
| Recognised lines and triangles | Shapes |
| Rectangles, ellipses (outline, fill, text) | Filled shapes, text centred |
| Text boxes, sticky notes | Text, sticky notes as a filled square |
| Connectors | Lines and curves |
| Images (JPEG, PDF) | Images (a PDF's first page rendered) |
| Deleted elements, search index, thumbnail | Left out |

Also older text boxes (RTF, with their font size and colour) and
notebooks made from an imported PDF (each page shows its page of it).
Elements that cannot be read are left out with a warning instead of
failing the import.

Not yet: shape rotation, connector arrowheads, text formatting beyond the
first size and colour, and calligraphy nib angles. Stroke widths of the
pressure pens are an estimate until compared with GoodNotes itself.

## Code

- `src/zip.ts`: reads the archive (the browser inflates entries).
- `src/binary.ts`: protobuf, LZ4 (`bv41`) and tpl decoding.
- `src/goodnotes.ts`: the notebook as plain data, in GoodNotes units.
- `src/convert.ts`: that data as an `ImportedNote` (`app/src/lib/plugins/importTypes.ts`).
- `src/rtf.ts`: the text of older text boxes.
- `src/main.ts`: registers the importer.
