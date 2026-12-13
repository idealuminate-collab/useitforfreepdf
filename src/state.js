// Centralized application state, history, and geometry utilities

export function uid(prefix = 'id') {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36).slice(-4)}`;
}

export const DEFAULT_TOOL_SETTINGS = {
  fontFamily: 'Helvetica',
  fontSize: 16,
  bold: false,
  italic: false,
  color: '#111827',
  highlightColor: '#facc15',
  whiteoutColor: '#ffffff',
  fillEnabled: false,
  fillColor: '#ffffff',
  strokeWidth: 3,
  opacity: 1,
  shapeKind: 'rect',
};

export const state = {
  docName: 'document.pdf',
  sourceDocs: new Map(), // docId -> Uint8Array
  pdfJsDocs: new Map(),  // docId -> PDFDocumentProxy
  pages: [],             // Array of PageModel
  annotations: new Map(),// pageId -> Array of Annotation
  currentPageIndex: 0,
  zoomMode: '1.25',      // 'fit' or numeric string
  zoom: 1.25,
  activeTool: 'select',
  selectedAnnotationId: null,
  selectedPageId: null,
  editingTextId: null,
  toolSettings: { ...DEFAULT_TOOL_SETTINGS },
  savedSignatures: [],   // Array of { id, dataUrl, width, height }
  pendingSignature: null,// { dataUrl, width, height } ready to stamp
  pendingImage: null,    // { dataUrl, width, height } ready to place
  undoStack: [],
  redoStack: [],
};

export function createSnapshot() {
  const pagesClone = state.pages.map((p) => ({ ...p }));
  const annsClone = new Map();
  for (const [pageId, list] of state.annotations.entries()) {
    annsClone.set(
      pageId,
      list.map((a) => ({
        ...a,
        points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
      }))
    );
  }
  return {
    pages: pagesClone,
    annotations: annsClone,
    currentPageIndex: state.currentPageIndex,
    selectedAnnotationId: state.selectedAnnotationId,
    selectedPageId: state.selectedPageId,
  };
}

export function pushHistory() {
  state.undoStack.push(createSnapshot());
  if (state.undoStack.length > 50) {
    state.undoStack.shift();
  }
  state.redoStack = [];
}

export function restoreSnapshot(snap) {
  state.pages = snap.pages.map((p) => ({ ...p }));
  state.annotations = new Map();
  for (const [pageId, list] of snap.annotations.entries()) {
    state.annotations.set(
      pageId,
      list.map((a) => ({
        ...a,
        points: a.points ? a.points.map((pt) => ({ ...pt })) : undefined,
      }))
    );
  }
  state.currentPageIndex = Math.min(snap.currentPageIndex, Math.max(0, state.pages.length - 1));
  state.selectedAnnotationId = snap.selectedAnnotationId;
  state.selectedPageId = snap.selectedPageId;
  state.editingTextId = null;
}

export function getPageAnnotations(pageId) {
  if (!state.annotations.has(pageId)) {
    state.annotations.set(pageId, []);
  }
  return state.annotations.get(pageId);
}

export function findAnnotation(annId) {
  if (!annId) return null;
  for (const [pageId, list] of state.annotations.entries()) {
    const ann = list.find((a) => a.id === annId);
    if (ann) return { pageId, ann, list };
  }
  return null;
}

export function getPageVisualSize(page) {
  const rot = ((page.rotation % 360) + 360) % 360;
  if (rot === 90 || rot === 270) {
    return { width: page.unrotatedHeight, height: page.unrotatedWidth };
  }
  return { width: page.unrotatedWidth, height: page.unrotatedHeight };
}

/**
 * Rotate annotations on a page by deltaDeg (+90 or -90) when the page itself is rotated,
 * keeping annotations aligned with the rotated page content.
 */
export function rotatePageAnnotations(pageId, oldVisualW, oldVisualH, deltaDeg) {
  const list = getPageAnnotations(pageId);
  const cw = ((deltaDeg % 360) + 360) % 360;
  if (cw === 0) return;

  const rotPt = (x, y) => {
    if (cw === 90) return { x: oldVisualH - y, y: x };
    if (cw === 270) return { x: y, y: oldVisualW - x };
    if (cw === 180) return { x: oldVisualW - x, y: oldVisualH - y };
    return { x, y };
  };

  for (const ann of list) {
    if (ann.type === 'draw' && ann.points) {
      ann.points = ann.points.map((p) => rotPt(p.x, p.y));
    } else if (ann.type === 'shape' && (ann.shapeKind === 'line' || ann.shapeKind === 'arrow')) {
      const p1 = rotPt(ann.x1, ann.y1);
      const p2 = rotPt(ann.x2, ann.y2);
      ann.x1 = p1.x;
      ann.y1 = p1.y;
      ann.x2 = p2.x;
      ann.y2 = p2.y;
    } else {
      const c1 = rotPt(ann.x, ann.y);
      const c2 = rotPt(ann.x + ann.w, ann.y + ann.h);
      ann.x = Math.min(c1.x, c2.x);
      ann.y = Math.min(c1.y, c2.y);
      ann.w = Math.abs(c2.x - c1.x);
      ann.h = Math.abs(c2.y - c1.y);
    }
  }
}

export function hexToRgb01(hex) {
  const clean = (hex || '#000000').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean.padEnd(6, '0');
  const num = parseInt(full, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}
