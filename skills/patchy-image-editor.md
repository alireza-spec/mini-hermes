---
name: patchy-image-editor
description: Create and edit images with Patchy 1.53 (free layered image editor, PSD in/out). Use whenever the user asks to make, edit, or fix an image, poster, card, banner, thumbnail, or PSD — especially layered work and Persian text on images. Headless JS scripts; no GUI. Installs on first use if missing.
---

# Patchy image editor — layered images, PSD, Persian text

Patchy 1.53, headless. Launcher once installed: `~/patchy/patchy.sh`
(it sets the offscreen platform; always use the launcher, never the raw binary).
Full API docs inside the install:
`~/patchy/squashfs-root/usr/share/patchy/scripts/scripting-guide.md` and `patchy.d.ts`.

## Install on first use (if ~/patchy/patchy.sh is missing)
    mkdir -p ~/patchy && cd ~/patchy
    curl -L -o PatchyLinux.AppImage https://github.com/SethRobinson/Patchy/releases/download/v1.53/PatchyLinux.AppImage
    sha256sum PatchyLinux.AppImage   # must be 7bef040eff21bac1dbf781c7ca695c059acc4189b3288aeebddf6e7457a94fb9
    chmod +x PatchyLinux.AppImage && ./PatchyLinux.AppImage --appimage-extract
    # wrapper patchy.sh:
    #   #!/bin/sh
    #   HERE="$(cd "$(dirname "$0")" && pwd)"
    #   export LANG=C.UTF-8
    #   export QT_QPA_PLATFORM=offscreen
    #   exec "$HERE/squashfs-root/usr/bin/patchy" "$@"
    chmod +x patchy.sh && ./patchy.sh --version   # Patchy 1.53
If it fails with a missing `libEGL.so.1`: `apt-get update && apt-get download libegl1 libegl-mesa0`,
extract both .debs under `~/patchy/deb-extract/`, copy `libEGL.so.1*` + `libEGL_mesa.so.0*`
into `~/patchy/libs/`, and add to the wrapper:
`export LD_LIBRARY_PATH="$HERE/libs"` and
`export __EGL_VENDOR_LIBRARY_FILENAMES="$HERE/deb-extract/usr/share/glvnd/egl_vendor.d/50_mesa.json"`.
Footprint ~284 MB without the AppImage (delete it after extract). Peak RAM ~161 MB/job.

## How to run a job (the normal route)
Write a JS job file, then run it headless:

    ~/patchy/patchy.sh --headless --run-script job.js \
      --script-output out.log --script-arg out=/tmp/patchy-out [input.psd|input.png]

- Exit 0 = ok, exit 4 = script error. `out.log` gets console.log output + `[done]`/`[failed]`.
- Inside the script: `patchy.args.out` reads `--script-arg out=...`. An input file passed
  as the last argument is opened before the script runs.
- Quick export without a script:
  `~/patchy/patchy.sh --headless --export out.jpg [--append-text " x"] input.psd`
- One job takes ~2 s (first run ~5–10 s, font cache).
- **ONE Patchy job at a time, never parallel.**
- Verify before claiming done: output file exists, check size and dimensions, then send
  it to the user as a photo/document in the same turn. Never claim an image is ready
  without the file verified on disk.

## Script API essentials
```js
var doc = app.newDocument(800, 600, { name: "poster" });
doc.addFillLayer("Backdrop", { type: "gradient", gradient: {
  type: "linear",
  colorStops: [{ position: 0, color: "#1b2a4a" }, { position: 1, color: "#3a6ea5" }],
  alphaStops: [{ position: 0, opacity: 1 }, { position: 1, opacity: 1 }] }});
doc.addShape("Sun", { type: "ellipse", x: 520, y: 60, width: 200, height: 200 },
  { fill: "#f6c453", stroke: { width: 6, paint: "#b97e1e" } });
var px = doc.addLayer("Bar");
px.fillRect(60, 380, 680, 36, "#e04040");
doc.addTextLayer("Title", { x: 60, y: 120, size: 54, color: "#ffffff" });
doc.addTextLayer("عنوان فارسی", { x: 60, y: 210, size: 44, color: "#ffe9a8",
  font: "Vazirmatn", direction: "rtl" });
doc.addSmartObject("/path/poster.jpg", { x: 40, y: 40, width: 300 });
doc.importFilesAsLayers(["/path/a.png", "/path/b.jpg"]);
var t = doc.findLayer("Title"); t.text = "New title";
if (!doc.exportAs("/tmp/patchy-out/poster.png")) throw new Error("export failed");
if (!doc.saveAs("/tmp/patchy-out/poster.psd")) throw new Error("save failed");
```
PSD round-trip is pixel-identical with layers and editable text preserved — save a PSD
alongside the PNG/JPEG whenever the user may want edits later.

## Persian text rules
- Always `font: "Vazirmatn"` and `direction: "rtl"` for Persian text layers. If Vazirmatn
  is not installed, download the TTFs (rastikerdar/vazirmatn releases) into
  `~/.local/share/fonts/` and run `fc-cache -f`.
- The bundled Noto Naskh Arabic has NO Latin glyphs — mixed Persian/Latin in one layer
  needs Vazirmatn (has both) or separate layers per script.
- `app.listFonts()` lists available families when the exact face matters.

## Quirks (proven — work around them, don't rediscover them)
1. **fillRect bounds:** on a fresh pixel layer, the first `fillRect` fixes the layer
   bounds; later `fillRect` calls outside those bounds are silently clipped. Use one
   layer per element, paint the full extent first, or use shape/fill layers (unaffected).
2. **Hidden layers:** editing a text layer resets hidden layers to visible. Do text
   edits first, hide layers after.
3. Harmless stderr noise: `propagateSizeHints` / `QThreadStorage` lines. Judge by exit
   code + `[done]` in the script-output log, not stderr.

## Fill-a-template pattern (cards/posters)
Build a layered PSD template with named layers once, save it, then per request: open the
PSD, `doc.findLayer(name)` each text/photo layer, replace text (`layer.text = ...`) or
swap the placed image, export PNG.

## MCP route (interactive editing)
`~/patchy/patchy.sh --mcp-connector` runs a stdio MCP server (8 tools: get_info,
get_help, get_state, execute_script — argument name is `code` — draw_strokes,
get_preview, undo, redo). The headless script route above is the default.
