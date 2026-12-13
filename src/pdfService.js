import { state, uid, hexToRgb01 } from './state.js';

// Configure pdf.js worker
if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';
}

const STANDARD_FONT_MAP = {
  Helvetica: {
    normal: 'Helvetica',
    bold: 'HelveticaBold',
    italic: 'HelveticaOblique',
    boldItalic: 'HelveticaBoldOblique',
  },
  TimesRoman: {
    normal: 'TimesRoman',
    bold: 'TimesRomanBold',
    italic: 'TimesRomanItalic',
    boldItalic: 'TimesRomanBoldItalic',
  },
  Courier: {
    normal: 'Courier',
    bold: 'CourierBold',
    italic: 'CourierOblique',
    boldItalic: 'CourierBoldOblique',
  },
};

export async function loadPdfBytes(bytes) {
  const docId = uid('doc');
  // Pass a slice because pdf.js can transfer/detach the underlying ArrayBuffer
  const loadingTask = window.pdfjsLib.getDocument({ data: bytes.slice() });
  const pdfJsDoc = await loadingTask.promise;

  state.sourceDocs.set(docId, bytes);
  state.pdfJsDocs.set(docId, pdfJsDoc);

  const pages = [];
  for (let i = 1; i <= pdfJsDoc.numPages; i++) {
    const pdfPage = await pdfJsDoc.getPage(i);
    const vp0 = pdfPage.getViewport({ scale: 1, rotation: 0 });
    pages.push({
      id: uid('pg'),
      kind: 'pdf',
      sourceDocId: docId,
      sourcePageIndex: i - 1,
      unrotatedWidth: vp0.width,
      unrotatedHeight: vp0.height,
      rotation: ((pdfPage.rotate || 0) % 360 + 360) % 360,
    });
  }

  return { docId, pdfJsDoc, pages };
}

export async function createBlankPdfBytes(width = 612, height = 792) {
  const { PDFDocument } = window.PDFLib;
  const doc = await PDFDocument.create();
  doc.addPage([width, height]);
  return await doc.save();
}

function sanitizeWinAnsi(text) {
  if (!text) return '';
  const replacements = {
    '\u2018': "'",
    '\u2019': "'",
    '\u201C': '"',
    '\u201D': '"',
    '\u2013': '-',
    '\u2014': '--',
    '\u2026': '...',
    '\u2022': '*',
    '\u00A0': ' ',
  };
  let out = '';
  for (const ch of text) {
    if (replacements[ch] !== undefined) {
      out += replacements[ch];
    } else {
      const code = ch.charCodeAt(0);
      // Standard WinAnsi printable range + newline/tab
      if (ch === '\n' || ch === '\r' || ch === '\t' || (code >= 32 && code <= 255)) {
        out += ch === '\t' ? '    ' : ch;
      } else {
        out += '?';
      }
    }
  }
  return out;
}

function dataUrlToBytes(dataUrl) {
  const parts = dataUrl.split(',');
  const mimeMatch = parts[0].match(/data:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const bin = atob(parts[1]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return { mime, bytes };
}

function normalizeImageToPngDataUrl(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth || 1;
      c.height = img.naturalHeight || 1;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

/**
 * Maps visual top-left coordinates (vx, vy) on a page with effective rotation `rot`
 * into the unrotated PDF page coordinate system (anchored at CropBox).
 */
function makeCoordMapper(cropBox, rot) {
  const cx = cropBox.x;
  const cy = cropBox.y;
  const cw = cropBox.width;
  const ch = cropBox.height;
  const r = ((rot % 360) + 360) % 360;

  return function visualToPdf(vx, vy) {
    if (r === 0) return { x: cx + vx, y: cy + ch - vy };
    if (r === 90) return { x: cx + vy, y: cy + vx };
    if (r === 180) return { x: cx + cw - vx, y: cy + vy };
    // r === 270
    return { x: cx + cw - vy, y: cy + ch - vx };
  };
}

export async function exportPdf(currentState) {
  const { PDFDocument, StandardFonts, rgb, degrees, LineCapStyle } = window.PDFLib;
  const outDoc = await PDFDocument.create();

  // Cache parsed source PDFDocuments
  const loadedSrcDocs = new Map();
  for (const pageModel of currentState.pages) {
    if (pageModel.kind === 'pdf' && !loadedSrcDocs.has(pageModel.sourceDocId)) {
      const srcBytes = currentState.sourceDocs.get(pageModel.sourceDocId);
      const srcDoc = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      loadedSrcDocs.set(pageModel.sourceDocId, srcDoc);
    }
  }

  // Font cache
  const embeddedFonts = new Map();
  async function getFont(family, bold, italic) {
    const fam = STANDARD_FONT_MAP[family] || STANDARD_FONT_MAP.Helvetica;
    const variant = bold && italic ? 'boldItalic' : bold ? 'bold' : italic ? 'italic' : 'normal';
    const fontKey = fam[variant];
    if (!embeddedFonts.has(fontKey)) {
      embeddedFonts.set(fontKey, await outDoc.embedFont(StandardFonts[fontKey]));
    }
    return embeddedFonts.get(fontKey);
  }

  // Image cache
  const embeddedImages = new Map();
  async function getEmbeddedImage(dataUrl) {
    if (embeddedImages.has(dataUrl)) return embeddedImages.get(dataUrl);
    let { mime, bytes } = dataUrlToBytes(dataUrl);
    let img;
    if (mime === 'image/jpeg' || mime === 'image/jpg') {
      img = await outDoc.embedJpg(bytes);
    } else if (mime === 'image/png') {
      img = await outDoc.embedPng(bytes);
    } else {
      const pngUrl = await normalizeImageToPngDataUrl(dataUrl);
      const converted = dataUrlToBytes(pngUrl);
      img = await outDoc.embedPng(converted.bytes);
    }
    embeddedImages.set(dataUrl, img);
    return img;
  }

  for (const pageModel of currentState.pages) {
    let outPage;
    if (pageModel.kind === 'pdf') {
      const srcDoc = loadedSrcDocs.get(pageModel.sourceDocId);
      const [copied] = await outDoc.copyPages(srcDoc, [pageModel.sourcePageIndex]);
      outPage = outDoc.addPage(copied);
    } else {
      outPage = outDoc.addPage([pageModel.unrotatedWidth, pageModel.unrotatedHeight]);
    }

    const rot = ((pageModel.rotation % 360) + 360) % 360;
    outPage.setRotation(degrees(rot));

    const cropBox = outPage.getCropBox();
    const toPdf = makeCoordMapper(cropBox, rot);
    const rotDeg = degrees(rot);

    const anns = currentState.annotations.get(pageModel.id) || [];
    for (const ann of anns) {
      const opacity = ann.opacity ?? 1;

      if (ann.type === 'whiteout' || ann.type === 'highlight') {
        const c = hexToRgb01(ann.color || (ann.type === 'whiteout' ? '#ffffff' : '#facc15'));
        const origin = toPdf(ann.x, ann.y + ann.h);
        outPage.drawRectangle({
          x: origin.x,
          y: origin.y,
          width: ann.w,
          height: ann.h,
          color: rgb(c.r, c.g, c.b),
          opacity,
          rotate: rotDeg,
        });
      } else if (ann.type === 'text') {
        if (ann.bgEnabled) {
          const bg = hexToRgb01(ann.bgColor || '#ffffff');
          const bgOrigin = toPdf(ann.x, ann.y + ann.h);
          outPage.drawRectangle({
            x: bgOrigin.x,
            y: bgOrigin.y,
            width: ann.w,
            height: ann.h,
            color: rgb(bg.r, bg.g, bg.b),
            opacity,
            rotate: rotDeg,
          });
        }
        const safeText = sanitizeWinAnsi(ann.text || '');
        if (safeText.trim().length > 0) {
          const font = await getFont(ann.fontFamily, ann.bold, ann.italic);
          const c = hexToRgb01(ann.color || '#111827');
          const fontSize = ann.fontSize || 16;
          const padX = 4;
          const padY = 2;
          const baseline = toPdf(ann.x + padX, ann.y + padY + fontSize * 0.88);
          outPage.drawText(safeText, {
            x: baseline.x,
            y: baseline.y,
            size: fontSize,
            font,
            color: rgb(c.r, c.g, c.b),
            opacity,
            maxWidth: Math.max(12, ann.w - padX * 2),
            lineHeight: fontSize * 1.25,
            rotate: rotDeg,
          });
        }
      } else if (ann.type === 'shape') {
        const stroke = hexToRgb01(ann.color || '#dc2626');
        const sw = ann.strokeWidth || 2;
        if (ann.shapeKind === 'rect') {
          const origin = toPdf(ann.x, ann.y + ann.h);
          const opts = {
            x: origin.x,
            y: origin.y,
            width: ann.w,
            height: ann.h,
            borderColor: rgb(stroke.r, stroke.g, stroke.b),
            borderWidth: sw,
            borderOpacity: opacity,
            rotate: rotDeg,
          };
          if (ann.fillEnabled) {
            const fill = hexToRgb01(ann.fillColor || '#ffffff');
            opts.color = rgb(fill.r, fill.g, fill.b);
            opts.opacity = opacity;
          }
          outPage.drawRectangle(opts);
        } else if (ann.shapeKind === 'ellipse') {
          const center = toPdf(ann.x + ann.w / 2, ann.y + ann.h / 2);
          const opts = {
            x: center.x,
            y: center.y,
            xScale: Math.max(1, ann.w / 2),
            yScale: Math.max(1, ann.h / 2),
            borderColor: rgb(stroke.r, stroke.g, stroke.b),
            borderWidth: sw,
            borderOpacity: opacity,
            rotate: rotDeg,
          };
          if (ann.fillEnabled) {
            const fill = hexToRgb01(ann.fillColor || '#ffffff');
            opts.color = rgb(fill.r, fill.g, fill.b);
            opts.opacity = opacity;
          }
          outPage.drawEllipse(opts);
        } else if (ann.shapeKind === 'line' || ann.shapeKind === 'arrow') {
          const p1 = toPdf(ann.x1, ann.y1);
          const p2 = toPdf(ann.x2, ann.y2);
          outPage.drawLine({
            start: p1,
            end: p2,
            thickness: sw,
            color: rgb(stroke.r, stroke.g, stroke.b),
            opacity,
            lineCap: LineCapStyle.Round,
          });
          if (ann.shapeKind === 'arrow') {
            const dx = ann.x2 - ann.x1;
            const dy = ann.y2 - ann.y1;
            const angle = Math.atan2(dy, dx);
            const headLen = Math.max(10, sw * 4);
            const spread = Math.PI / 6;
            const left = toPdf(
              ann.x2 - headLen * Math.cos(angle - spread),
              ann.y2 - headLen * Math.sin(angle - spread)
            );
            const right = toPdf(
              ann.x2 - headLen * Math.cos(angle + spread),
              ann.y2 - headLen * Math.sin(angle + spread)
            );
            outPage.drawLine({
              start: p2,
              end: left,
              thickness: sw,
              color: rgb(stroke.r, stroke.g, stroke.b),
              opacity,
              lineCap: LineCapStyle.Round,
            });
            outPage.drawLine({
              start: p2,
              end: right,
              thickness: sw,
              color: rgb(stroke.r, stroke.g, stroke.b),
              opacity,
              lineCap: LineCapStyle.Round,
            });
          }
        }
      } else if (ann.type === 'draw' && ann.points && ann.points.length > 0) {
        const stroke = hexToRgb01(ann.color || '#111827');
        const sw = ann.strokeWidth || 3;
        if (ann.points.length === 1) {
          const pt = toPdf(ann.points[0].x, ann.points[0].y);
          outPage.drawCircle({
            x: pt.x,
            y: pt.y,
            size: sw / 2,
            color: rgb(stroke.r, stroke.g, stroke.b),
            opacity,
          });
        } else {
          for (let i = 1; i < ann.points.length; i++) {
            const a = toPdf(ann.points[i - 1].x, ann.points[i - 1].y);
            const b = toPdf(ann.points[i].x, ann.points[i].y);
            outPage.drawLine({
              start: a,
              end: b,
              thickness: sw,
              color: rgb(stroke.r, stroke.g, stroke.b),
              opacity,
              lineCap: LineCapStyle.Round,
            });
          }
        }
      } else if ((ann.type === 'image' || ann.type === 'signature') && ann.dataUrl) {
        const img = await getEmbeddedImage(ann.dataUrl);
        const origin = toPdf(ann.x, ann.y + ann.h);
        outPage.drawImage(img, {
          x: origin.x,
          y: origin.y,
          width: ann.w,
          height: ann.h,
          opacity,
          rotate: rotDeg,
        });
      }
    }
  }

  return await outDoc.save();
}
