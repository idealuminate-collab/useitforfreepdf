# UseItForFreePDF — Client-Side PDF Editor

A 100% client-side PDF editor web application built with vanilla HTML/CSS/ES modules, `pdf.js`, and `pdf-lib`. All files are processed locally in your browser.

## Features
- Open any PDF via file picker or drag-and-drop, or create blank PDFs
- Add & style text boxes (font family, size, bold, italic, color, background fill, inline editing)
- Whiteout/cover rectangles and translucent highlights
- Freehand ink drawing and vector shapes (rectangle, circle/ellipse, line, arrow)
- 3-tab Signature modal (Draw, Type, Upload) with saved signatures tray
- Insert PNG/JPG images
- Page management: rotate, duplicate, reorder (arrows or drag-and-drop), insert blank pages, delete, and merge another PDF
- 50-step Undo/Redo and high-accuracy PDF export via `pdf-lib`

## Running Locally
Requires Python 3 (or any static HTTP server that serves `.js` as `application/javascript`).

```bash
python serve.py 8765
```

Then open http://127.0.0.1:8765/ in your browser.

##Demo: https://use-it-for-free-pdf.onrender.com/
