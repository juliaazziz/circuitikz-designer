# CircuiTi*k*Z Designer for the desktop

An offline macOS app for drawing electrical circuits and exporting them as LaTeX/CircuiTi*k*Z code.

This is a fork of [CircuiTikZ-Designer](https://github.com/Circuit2TikZ/CircuiTikZ-Designer) by Manuel Kirzinger
and contributors, which is a web app. This fork adds:

- **A real desktop app.** Works without any network connection (MathJax, fonts and symbols are bundled, no
  analytics). One window per document, native menu, `⌘S` saves to the file, unsaved changes are prompted for,
  recent documents, double click a `.ctd` file to open it.
- **More styling**, all of it exported as valid TikZ:
  - fill color, line color, line width, opacity and dash style for circuit symbols (e.g. colored logic gates)
  - rounded corners for rectangles, polygons and wires
  - drop shadows for rectangles, ellipses and polygons
  - style presets, copy/paste style (`⌘⌥C` / `⌘⌥V`) and a default style for new components
- **Import of CircuiTi*k*Z code** which was exported by this app or by any version of the web app.

## Install

Download the `.dmg` from the [releases](../../releases) (or the artifact of the latest
[build](../../actions/workflows/build.yml)), open it and drag the app to *Applications*. The app runs on Apple
Silicon and Intel Macs.

The app is not signed with an Apple Developer ID, so macOS refuses to open it on the first launch. Either right
click the app, choose *Open* and confirm, or remove the quarantine flag once:

```bash
xattr -dr com.apple.quarantine "/Applications/CircuiTikZ Designer.app"
```

## Files

| File | |
| --- | --- |
| `.ctd` | The native document (JSON). Also opens `.json` files saved by the web app. |
| `.tikz`, `.tex`, `.pgf` | Export via *File → Export CircuiTikZ Code…*, import via *File → Open…* |

### Importing CircuiTi*k*Z code

By default the export appends the complete design as a block of TeX comments. Opening such a file restores the
design exactly, including groups. If the code was edited after the export, or was exported without that block
(e.g. by the web app), the code itself is converted:

- Everything the designer can export is understood: all symbols with their options, labels, voltage and current
  arrows, poles, wires, shapes, text and all styling.
- Common hand written variations are understood as well: `to[R=$R_1$]` style shorthands for the most common
  components, chained `to[...]` on one path, relative coordinates, named colors and line widths like `thick`.
- Whatever can not be converted is listed after the import instead of being dropped silently. Arbitrary
  TikZ (`\foreach`, styles, paths between node anchors, ...) is not supported.

Imported code and the re-exported code of the result are identical apart from the last digit of some derived
lengths, which is covered by tests for every symbol and property.

## Development

```bash
npm install
```

```bash
npm run app
```

`npm run app` builds the web app into `dist/` and starts it in Electron. `npm start` serves the editor in a
browser with live reload instead.

```bash
npm test
```

The tests start the Electron app and check that exported code survives an import for every symbol in every
variant and for every property. On Linux without a display run them with `xvfb-run -a npm test`.

```bash
npm run make:mac
```

Builds the universal `.dmg` into `out/make/`. This only works on macOS; the GitHub workflow in
`.github/workflows/build.yml` does it for every push and attaches the result to a release for tags like `v1.0.0`.

### Structure

| Path | |
| --- | --- |
| `electron/` | Main process: windows, menu, file access. The renderer is sandboxed and only talks to it through `preload.js`. |
| `src/scripts/controllers/desktopController.ts` | Renderer side of the desktop integration |
| `src/scripts/mixins/` | Component capabilities, among them `fillable`, `strokable`, `roundable` and `shadowable` |
| `src/scripts/utils/symbolStyle.ts` | Per instance styling of symbols |
| `src/scripts/controllers/styleController.ts` | Presets, default styles, copy/paste of styles |
| `src/scripts/import/` | The CircuiTikZ parser and importer and the embedded design data |

## License

GPL-3.0-only, like the original project. See [LICENSE](LICENSE).
