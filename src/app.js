import {
  state,
  uid,
  pushHistory,
  restoreSnapshot,
  findAnnotation,
  getPageAnnotations,
  getPageVisualSize,
  rotatePageAnnotations,
} from './state.js';
import {
  loadPdfBytes,
  createBlankPdfBytes,
  exportPdf,
} from './pdfService.js';
import { renderPageOverlay } from './overlay.js';
import { initSignatureModal } from './signatureModal.js';

// DOM References
const dom = {
  btnOpen: document.getElementById('btn-open'),
  btnNew: document.getElementById('btn-new'),
  btnMerge: document.getElementById('btn-merge'),
  btnUndo: document.getElementById('btn-undo'),
  btnRedo: document.getElementById('btn-redo'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  zoomSelect: document.getElementById('zoom-select'),
  btnPrevPage: document.getElementById('btn-prev-page'),
  btnNextPage: document.getElementById('btn-next-page'),
  pageInput: document.getElementById('page-input'),
  pageTotal: document.getElementById('page-total'),
  btnToggleSidebar: document.getElementById('btn-toggle-sidebar'),
  btnExport: document.getElementById('btn-export'),
  docMeta: document.getElementById('doc-meta'),
  docName: document.getElementById('doc-name'),
  docPagesBadge: document.getElementById('doc-pages-badge'),

  propertiesBar: document.getElementById('properties-bar'),
  propShapeGroup: document.getElementById('prop-shape-group'),
  shapeKindBtns: document.querySelectorAll('#shape-kind-group .seg-btn'),
  propFontGroup: document.getElementById('prop-font-group'),
  propFontFamily: document.getElementById('prop-font-family'),
  propFontSize: document.getElementById('prop-font-size'),
  propBold: document.getElementById('prop-bold'),
  propItalic: document.getElementById('prop-italic'),
  propColorGroup: document.getElementById('prop-color-group'),
  propColorLabel: document.getElementById('prop-color-label'),
  colorSwatches: document.querySelectorAll('#color-swatches .swatch'),
  propColor: document.getElementById('prop-color'),
  propFillGroup: document.getElementById('prop-fill-group'),
  propFillEnabled: document.getElementById('prop-fill-enabled'),
  propFillColor: document.getElementById('prop-fill-color'),
  propStrokeGroup: document.getElementById('prop-stroke-group'),
  propStrokeWidth: document.getElementById('prop-stroke-width'),
  propStrokeVal: document.getElementById('prop-stroke-val'),
  propOpacityGroup: document.getElementById('prop-opacity-group'),
  propOpacity: document.getElementById('prop-opacity'),
  propOpacityVal: document.getElementById('prop-opacity-val'),
  propSelectionActions: document.getElementById('prop-selection-actions'),
  btnDuplicateAnn: document.getElementById('btn-duplicate-ann'),
  btnDeleteAnn: document.getElementById('btn-delete-ann'),

  toolBtns: document.querySelectorAll('.tool-btn'),
  sidebar: document.getElementById('sidebar'),
  btnInsertBlank: document.getElementById('btn-insert-blank'),
  thumbnailsList: document.getElementById('thumbnails-list'),
  viewport: document.getElementById('viewport'),
  welcomeScreen: document.getElementById('welcome-screen'),
  pagesContainer: document.getElementById('pages-container'),

  btnWelcomeOpen: document.getElementById('btn-welcome-open'),
  btnWelcomeBlank: document.getElementById('btn-welcome-blank'),

  inputPdfFile: document.getElementById('input-pdf-file'),
  inputMergeFile: document.getElementById('input-merge-file'),
  inputImageFile: document.getElementById('input-image-file'),
  toastContainer: document.getElementById('toast-container'),
};

let dragSrcThumbIdx = null;
let sigModal = null;

function showToast(message, isError = false) {
  const el = document.createElement('div');
  el.className = `toast${isError ? ' error' : ''}`;
  el.textContent = message;
  dom.toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function getOverlayCallbacks() {
  return {
    onOverlayChanged: (pageId) => {
      updateHeaderControls();
      updatePropertiesBar();
      const pageIdx = state.pages.findIndex((p) => p.id === pageId);
      if (pageIdx !== -1) {
        const wrapper = dom.pagesContainer.children[pageIdx];
        const overlay = wrapper?.querySelector('.page-overlay');
        if (overlay) {
          renderPageOverlay(state.pages[pageIdx], overlay, getOverlayCallbacks());
        }
      }
    },
    onSelectionChanged: () => {
      updatePropertiesBar();
    },
    onPageFocused: (idx) => {
      updatePageIndicator(idx);
    },
    onToolAutoSwitched: () => {
      syncToolButtons();
      updatePropertiesBar();
    },
    onNeedAsset: (tool) => {
      if (tool === 'signature') {
        sigModal.open();
      } else if (tool === 'image') {
        dom.inputImageFile.click();
      }
    },
  };
}

function syncToolButtons() {
  dom.toolBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === state.activeTool);
  });
}

function setActiveTool(tool) {
  if (tool === 'signature') {
    sigModal.open();
    return;
  }
  if (tool === 'image') {
    dom.inputImageFile.click();
    return;
  }
  state.activeTool = tool;
  if (tool !== 'select') {
    state.selectedAnnotationId = null;
    state.editingTextId = null;
  }
  syncToolButtons();
  updatePropertiesBar();
  rerenderAllOverlays();
}

function computeEffectiveZoom() {
  if (state.zoomMode === 'fit' && state.pages.length > 0) {
    const firstSize = getPageVisualSize(state.pages[state.currentPageIndex] || state.pages[0]);
    const avail = Math.max(320, dom.viewport.clientWidth - 64);
    state.zoom = Math.max(0.4, Math.min(2.5, avail / firstSize.width));
  } else {
    state.zoom = parseFloat(state.zoomMode) || 1.25;
  }
}

function updateHeaderControls() {
  const hasDoc = state.pages.length > 0;
  dom.btnMerge.disabled = !hasDoc;
  dom.btnZoomOut.disabled = !hasDoc;
  dom.btnZoomIn.disabled = !hasDoc;
  dom.zoomSelect.disabled = !hasDoc;
  dom.btnPrevPage.disabled = !hasDoc || state.currentPageIndex <= 0;
  dom.btnNextPage.disabled = !hasDoc || state.currentPageIndex >= state.pages.length - 1;
  dom.pageInput.disabled = !hasDoc;
  dom.btnExport.disabled = !hasDoc;
  dom.btnInsertBlank.disabled = !hasDoc;
  dom.btnUndo.disabled = state.undoStack.length === 0;
  dom.btnRedo.disabled = state.redoStack.length === 0;

  dom.docMeta.hidden = !hasDoc;
  dom.docName.textContent = state.docName;
  dom.docPagesBadge.textContent = `${state.pages.length} ${state.pages.length === 1 ? 'page' : 'pages'}`;
  dom.pageTotal.textContent = String(state.pages.length);
  dom.pageInput.max = String(Math.max(1, state.pages.length));
  dom.pageInput.value = String(hasDoc ? state.currentPageIndex + 1 : 0);

  dom.welcomeScreen.hidden = hasDoc;
  dom.pagesContainer.hidden = !hasDoc;
}

function updatePageIndicator(idx) {
  state.currentPageIndex = idx;
  dom.pageInput.value = String(idx + 1);
  dom.btnPrevPage.disabled = idx <= 0;
  dom.btnNextPage.disabled = idx >= state.pages.length - 1;
  Array.from(dom.thumbnailsList.children).forEach((el, i) => {
    el.classList.toggle('active', i === idx);
  });
  Array.from(dom.pagesContainer.children).forEach((el, i) => {
    el.classList.toggle('current-page', i === idx);
  });
}

function updatePropertiesBar() {
  const hasDoc = state.pages.length > 0;
  if (!hasDoc) {
    dom.propertiesBar.hidden = true;
    return;
  }

  const found = findAnnotation(state.selectedAnnotationId);
  const selected = found?.ann || null;
  const mode = selected ? selected.type : state.activeTool;

  const showBar =
    selected ||
    ['text', 'whiteout', 'highlight', 'draw', 'shape'].includes(state.activeTool);
  dom.propertiesBar.hidden = !showBar;
  if (!showBar) return;

  dom.propShapeGroup.hidden = mode !== 'shape';
  dom.propFontGroup.hidden = mode !== 'text';
  dom.propColorGroup.hidden = !['text', 'whiteout', 'highlight', 'draw', 'shape'].includes(mode);
  dom.propFillGroup.hidden = !(
    (mode === 'shape' && (!selected || (selected.shapeKind !== 'line' && selected.shapeKind !== 'arrow'))) ||
    mode === 'text'
  );
  dom.propStrokeGroup.hidden = !(mode === 'draw' || mode === 'shape');
  dom.propOpacityGroup.hidden = !['text', 'highlight', 'draw', 'shape', 'image', 'signature'].includes(mode);
  dom.propSelectionActions.hidden = !selected;

  const src = selected || state.toolSettings;
  if (mode === 'shape') {
    const kind = selected ? selected.shapeKind : state.toolSettings.shapeKind;
    dom.shapeKindBtns.forEach((b) => b.classList.toggle('active', b.dataset.shape === kind));
  }
  if (mode === 'text') {
    dom.propFontFamily.value = src.fontFamily || 'Helvetica';
    dom.propFontSize.value = String(src.fontSize || 16);
    dom.propBold.classList.toggle('active', !!src.bold);
    dom.propItalic.classList.toggle('active', !!src.italic);
  }

  let activeColor = src.color || '#111827';
  if (!selected) {
    if (mode === 'highlight') activeColor = state.toolSettings.highlightColor;
    else if (mode === 'whiteout') activeColor = state.toolSettings.whiteoutColor;
  }
  dom.propColorLabel.textContent = mode === 'shape' ? 'Stroke' : mode === 'whiteout' ? 'Cover' : 'Color';
  dom.propColor.value = activeColor;
  dom.colorSwatches.forEach((sw) => {
    sw.classList.toggle('active', sw.dataset.color.toLowerCase() === activeColor.toLowerCase());
  });

  if (mode === 'text') {
    dom.propFillEnabled.checked = !!(selected ? selected.bgEnabled : state.toolSettings.fillEnabled);
    dom.propFillColor.value = (selected ? selected.bgColor : state.toolSettings.fillColor) || '#ffffff';
  } else {
    dom.propFillEnabled.checked = !!src.fillEnabled;
    dom.propFillColor.value = src.fillColor || '#ffffff';
  }

  const sw = src.strokeWidth || 3;
  dom.propStrokeWidth.value = String(sw);
  dom.propStrokeVal.textContent = `${sw}px`;

  const op = Math.round(((selected ? selected.opacity : mode === 'highlight' ? 0.38 : state.toolSettings.opacity) ?? 1) * 100);
  dom.propOpacity.value = String(op);
  dom.propOpacityVal.textContent = `${op}%`;
}

async function renderPdfPageCanvas(pageModel, canvas, scale) {
  const dpr = window.devicePixelRatio || 1;
  const { width, height } = getPageVisualSize(pageModel);
  const cssW = Math.round(width * scale);
  const cssH = Math.round(height * scale);

  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width = Math.max(1, Math.round(cssW * dpr));
  canvas.height = Math.max(1, Math.round(cssH * dpr));

  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cssW, cssH);

  if (pageModel.kind === 'pdf') {
    const pdfJsDoc = state.pdfJsDocs.get(pageModel.sourceDocId);
    const pdfPage = await pdfJsDoc.getPage(pageModel.sourcePageIndex + 1);
    const viewport = pdfPage.getViewport({ scale, rotation: pageModel.rotation });
    await pdfPage.render({ canvasContext: ctx, viewport }).promise;
  }
}

function rerenderAllOverlays() {
  const cbs = getOverlayCallbacks();
  state.pages.forEach((pageModel, idx) => {
    const wrapper = dom.pagesContainer.children[idx];
    const overlay = wrapper?.querySelector('.page-overlay');
    if (overlay) {
      renderPageOverlay(pageModel, overlay, cbs);
    }
  });
}

async function renderDocumentView() {
  updateHeaderControls();
  updatePropertiesBar();

  if (state.pages.length === 0) {
    dom.pagesContainer.innerHTML = '';
    dom.thumbnailsList.innerHTML = '<div class="sidebar-empty">No document loaded</div>';
    return;
  }

  computeEffectiveZoom();
  const cbs = getOverlayCallbacks();

  // Render main pages
  dom.pagesContainer.innerHTML = '';
  const pageRenderTasks = [];

  state.pages.forEach((pageModel, idx) => {
    const { width, height } = getPageVisualSize(pageModel);
    const cssW = Math.round(width * state.zoom);
    const cssH = Math.round(height * state.zoom);

    const wrapper = document.createElement('div');
    wrapper.className = `page-wrapper${idx === state.currentPageIndex ? ' current-page' : ''}`;
    wrapper.style.width = `${cssW}px`;
    wrapper.style.height = `${cssH}px`;
    wrapper.dataset.pageId = pageModel.id;

    const canvas = document.createElement('canvas');
    canvas.className = 'page-pdf-canvas';
    wrapper.appendChild(canvas);

    const overlay = document.createElement('div');
    overlay.className = 'page-overlay';
    wrapper.appendChild(overlay);

    const label = document.createElement('div');
    label.className = 'page-badge-label';
    label.textContent = `Page ${idx + 1}`;
    wrapper.appendChild(label);

    dom.pagesContainer.appendChild(wrapper);
    renderPageOverlay(pageModel, overlay, cbs);
    pageRenderTasks.push(renderPdfPageCanvas(pageModel, canvas, state.zoom));
  });

  // Render thumbnails
  dom.thumbnailsList.innerHTML = '';
  const thumbTasks = [];
  state.pages.forEach((pageModel, idx) => {
    const card = document.createElement('div');
    card.className = `thumb-card${idx === state.currentPageIndex ? ' active' : ''}`;
    card.draggable = true;

    card.addEventListener('dragstart', (ev) => {
      dragSrcThumbIdx = idx;
      ev.dataTransfer.effectAllowed = 'move';
    });
    card.addEventListener('dragover', (ev) => {
      ev.preventDefault();
      card.classList.add('drag-over');
    });
    card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
    card.addEventListener('drop', (ev) => {
      ev.preventDefault();
      card.classList.remove('drag-over');
      if (dragSrcThumbIdx !== null && dragSrcThumbIdx !== idx) {
        reorderPage(dragSrcThumbIdx, idx);
      }
      dragSrcThumbIdx = null;
    });

    const wrap = document.createElement('div');
    wrap.className = 'thumb-canvas-wrap';
    const thumbCanvas = document.createElement('canvas');
    wrap.appendChild(thumbCanvas);
    card.appendChild(wrap);

    const footer = document.createElement('div');
    footer.className = 'thumb-footer';

    const num = document.createElement('span');
    num.className = 'thumb-num';
    num.textContent = `${idx + 1}`;
    footer.appendChild(num);

    const actions = document.createElement('div');
    actions.className = 'thumb-actions';

    const btnRot = makeThumbBtn('↻', 'Rotate 90° clockwise', () => rotatePage(idx, 90));
    const btnDup = makeThumbBtn('⧉', 'Duplicate page', () => duplicatePage(idx));
    const btnUp = makeThumbBtn('↑', 'Move up', () => reorderPage(idx, idx - 1));
    const btnDown = makeThumbBtn('↓', 'Move down', () => reorderPage(idx, idx + 1));
    const btnDel = makeThumbBtn('✕', 'Delete page', () => deletePage(idx), true);
    if (idx === 0) btnUp.disabled = true;
    if (idx === state.pages.length - 1) btnDown.disabled = true;
    if (state.pages.length <= 1) btnDel.disabled = true;

    actions.append(btnRot, btnDup, btnUp, btnDown, btnDel);
    footer.appendChild(actions);
    card.appendChild(footer);

    card.addEventListener('click', () => scrollToPage(idx));
    dom.thumbnailsList.appendChild(card);

    const { width } = getPageVisualSize(pageModel);
    const thumbScale = Math.min(0.24, 150 / width);
    thumbTasks.push(renderPdfPageCanvas(pageModel, thumbCanvas, thumbScale));
  });

  await Promise.all([...pageRenderTasks, ...thumbTasks]);
}

function makeThumbBtn(symbol, title, onClick, isDanger = false) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `thumb-btn${isDanger ? ' danger' : ''}`;
  b.textContent = symbol;
  b.title = title;
  b.addEventListener('click', (ev) => {
    ev.stopPropagation();
    onClick();
  });
  return b;
}

function scrollToPage(idx) {
  if (idx < 0 || idx >= state.pages.length) return;
  updatePageIndicator(idx);
  const el = dom.pagesContainer.children[idx];
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Page Operations
function rotatePage(idx, deltaDeg) {
  const page = state.pages[idx];
  if (!page) return;
  pushHistory();
  const oldSize = getPageVisualSize(page);
  page.rotation = ((page.rotation + deltaDeg) % 360 + 360) % 360;
  rotatePageAnnotations(page.id, oldSize.width, oldSize.height, deltaDeg);
  renderDocumentView();
}

function duplicatePage(idx) {
  const page = state.pages[idx];
  if (!page) return;
  pushHistory();
  const copyId = uid('pg');
  const copyPage = { ...page, id: copyId };
  const origAnns = getPageAnnotations(page.id);
  state.annotations.set(
    copyId,
    origAnns.map((a) => ({
      ...a,
      id: uid('ann'),
      points: a.points ? a.points.map((p) => ({ ...p })) : undefined,
    }))
  );
  state.pages.splice(idx + 1, 0, copyPage);
  state.currentPageIndex = idx + 1;
  renderDocumentView();
  showToast('Page duplicated');
}

function reorderPage(fromIdx, toIdx) {
  if (toIdx < 0 || toIdx >= state.pages.length || fromIdx === toIdx) return;
  pushHistory();
  const [moved] = state.pages.splice(fromIdx, 1);
  state.pages.splice(toIdx, 0, moved);
  state.currentPageIndex = toIdx;
  renderDocumentView();
}

function deletePage(idx) {
  if (state.pages.length <= 1) {
    showToast('Cannot delete the only remaining page.', true);
    return;
  }
  pushHistory();
  const [removed] = state.pages.splice(idx, 1);
  state.annotations.delete(removed.id);
  state.currentPageIndex = Math.min(state.currentPageIndex, state.pages.length - 1);
  if (state.selectedPageId === removed.id) {
    state.selectedAnnotationId = null;
    state.selectedPageId = null;
  }
  renderDocumentView();
  showToast('Page removed');
}

function insertBlankPage() {
  pushHistory();
  const refPage = state.pages[state.currentPageIndex] || { unrotatedWidth: 612, unrotatedHeight: 792 };
  const refSize = refPage.id ? getPageVisualSize(refPage) : { width: 612, height: 792 };
  const newPage = {
    id: uid('pg'),
    kind: 'blank',
    unrotatedWidth: refSize.width,
    unrotatedHeight: refSize.height,
    rotation: 0,
  };
  const insertAt = state.pages.length > 0 ? state.currentPageIndex + 1 : 0;
  state.pages.splice(insertAt, 0, newPage);
  state.currentPageIndex = insertAt;
  renderDocumentView();
  showToast('Blank page inserted');
}

// Document Loading & Merging
async function openPdfBytes(bytes, fileName) {
  try {
    const loaded = await loadPdfBytes(bytes);
    state.docName = fileName || 'document.pdf';
    state.pages = loaded.pages;
    state.annotations = new Map();
    state.currentPageIndex = 0;
    state.selectedAnnotationId = null;
    state.selectedPageId = null;
    state.editingTextId = null;
    state.undoStack = [];
    state.redoStack = [];
    await renderDocumentView();
    showToast(`Opened ${state.docName} (${state.pages.length} pages)`);
  } catch (err) {
    console.error(err);
    showToast('Could not open PDF. Make sure it is a valid, uncorrupted PDF file.', true);
  }
}

async function mergePdfBytes(bytes, fileName) {
  try {
    pushHistory();
    const loaded = await loadPdfBytes(bytes);
    state.pages.push(...loaded.pages);
    await renderDocumentView();
    showToast(`Merged ${loaded.pages.length} page(s) from ${fileName}`);
  } catch (err) {
    console.error(err);
    showToast('Failed to merge PDF file.', true);
  }
}

async function handleFileOpen(file, isMerge = false) {
  if (!file) return;
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (isMerge && state.pages.length > 0) {
    await mergePdfBytes(bytes, file.name);
  } else {
    await openPdfBytes(bytes, file.name);
  }
}

// Property Bar Bindings
function mutateSelectedOrSettings(mutator, recordUndo = true) {
  const found = findAnnotation(state.selectedAnnotationId);
  if (found) {
    if (recordUndo) pushHistory();
    mutator(found.ann, true);
    updatePropertiesBar();
    updateHeaderControls();
    const pageIdx = state.pages.findIndex((p) => p.id === found.pageId);
    if (pageIdx !== -1) {
      const wrapper = dom.pagesContainer.children[pageIdx];
      const overlay = wrapper?.querySelector('.page-overlay');
      if (overlay) renderPageOverlay(state.pages[pageIdx], overlay, getOverlayCallbacks());
    }
  } else {
    mutator(state.toolSettings, false);
    updatePropertiesBar();
  }
}

function bindPropertiesBar() {
  dom.shapeKindBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.toolSettings.shapeKind = btn.dataset.shape;
      updatePropertiesBar();
    });
  });

  dom.propFontFamily.addEventListener('change', () => {
    mutateSelectedOrSettings((t) => { t.fontFamily = dom.propFontFamily.value; });
  });
  dom.propFontSize.addEventListener('change', () => {
    const val = Math.max(6, Math.min(144, parseInt(dom.propFontSize.value, 10) || 16));
    mutateSelectedOrSettings((t) => { t.fontSize = val; });
  });
  dom.propBold.addEventListener('click', () => {
    mutateSelectedOrSettings((t) => { t.bold = !t.bold; });
  });
  dom.propItalic.addEventListener('click', () => {
    mutateSelectedOrSettings((t) => { t.italic = !t.italic; });
  });

  const applyColor = (hex) => {
    mutateSelectedOrSettings((t, isAnn) => {
      if (isAnn) {
        t.color = hex;
      } else if (state.activeTool === 'highlight') {
        state.toolSettings.highlightColor = hex;
      } else if (state.activeTool === 'whiteout') {
        state.toolSettings.whiteoutColor = hex;
      } else {
        state.toolSettings.color = hex;
      }
    });
  };

  dom.colorSwatches.forEach((sw) => {
    sw.addEventListener('click', () => applyColor(sw.dataset.color));
  });
  dom.propColor.addEventListener('change', () => applyColor(dom.propColor.value));

  dom.propFillEnabled.addEventListener('change', () => {
    mutateSelectedOrSettings((t, isAnn) => {
      if (isAnn && t.type === 'text') t.bgEnabled = dom.propFillEnabled.checked;
      else t.fillEnabled = dom.propFillEnabled.checked;
    });
  });
  dom.propFillColor.addEventListener('change', () => {
    mutateSelectedOrSettings((t, isAnn) => {
      if (isAnn && t.type === 'text') t.bgColor = dom.propFillColor.value;
      else t.fillColor = dom.propFillColor.value;
    });
  });

  dom.propStrokeWidth.addEventListener('change', () => {
    const sw = parseInt(dom.propStrokeWidth.value, 10) || 3;
    mutateSelectedOrSettings((t) => { t.strokeWidth = sw; });
  });
  dom.propStrokeWidth.addEventListener('input', () => {
    dom.propStrokeVal.textContent = `${dom.propStrokeWidth.value}px`;
  });

  dom.propOpacity.addEventListener('change', () => {
    const op = Math.max(0.1, Math.min(1, (parseInt(dom.propOpacity.value, 10) || 100) / 100));
    mutateSelectedOrSettings((t) => { t.opacity = op; });
  });
  dom.propOpacity.addEventListener('input', () => {
    dom.propOpacityVal.textContent = `${dom.propOpacity.value}%`;
  });

  dom.btnDeleteAnn.addEventListener('click', deleteSelectedAnnotation);
  dom.btnDuplicateAnn.addEventListener('click', duplicateSelectedAnnotation);
}

function deleteSelectedAnnotation() {
  const found = findAnnotation(state.selectedAnnotationId);
  if (!found) return;
  pushHistory();
  const idx = found.list.findIndex((a) => a.id === found.ann.id);
  if (idx !== -1) found.list.splice(idx, 1);
  state.selectedAnnotationId = null;
  state.selectedPageId = null;
  getOverlayCallbacks().onOverlayChanged(found.pageId);
}

function duplicateSelectedAnnotation() {
  const found = findAnnotation(state.selectedAnnotationId);
  if (!found) return;
  pushHistory();
  const clone = {
    ...found.ann,
    id: uid('ann'),
    points: found.ann.points ? found.ann.points.map((p) => ({ x: p.x + 14, y: p.y + 14 })) : undefined,
  };
  if (clone.x !== undefined) clone.x += 14;
  if (clone.y !== undefined) clone.y += 14;
  if (clone.x1 !== undefined) {
    clone.x1 += 14;
    clone.y1 += 14;
    clone.x2 += 14;
    clone.y2 += 14;
  }
  found.list.push(clone);
  state.selectedAnnotationId = clone.id;
  getOverlayCallbacks().onOverlayChanged(found.pageId);
}

function undo() {
  if (state.undoStack.length === 0) return;
  const currentSnap = {
    pages: state.pages.map((p) => ({ ...p })),
    annotations: new Map(
      Array.from(state.annotations.entries()).map(([k, v]) => [
        k,
        v.map((a) => ({ ...a, points: a.points ? a.points.map((p) => ({ ...p })) : undefined })),
      ])
    ),
    currentPageIndex: state.currentPageIndex,
    selectedAnnotationId: state.selectedAnnotationId,
    selectedPageId: state.selectedPageId,
  };
  state.redoStack.push(currentSnap);
  const prev = state.undoStack.pop();
  restoreSnapshot(prev);
  renderDocumentView();
}

function redo() {
  if (state.redoStack.length === 0) return;
  const currentSnap = {
    pages: state.pages.map((p) => ({ ...p })),
    annotations: new Map(
      Array.from(state.annotations.entries()).map(([k, v]) => [
        k,
        v.map((a) => ({ ...a, points: a.points ? a.points.map((p) => ({ ...p })) : undefined })),
      ])
    ),
    currentPageIndex: state.currentPageIndex,
    selectedAnnotationId: state.selectedAnnotationId,
    selectedPageId: state.selectedPageId,
  };
  state.undoStack.push(currentSnap);
  const next = state.redoStack.pop();
  restoreSnapshot(next);
  renderDocumentView();
}

async function handleExport() {
  if (state.pages.length === 0) return;
  if (state.editingTextId) {
    document.querySelector('.ann-text-editor')?.blur();
  }
  try {
    dom.btnExport.disabled = true;
    const pdfBytes = await exportPdf(state);
    const blob = new Blob([pdfBytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const base = state.docName.replace(/\.pdf$/i, '');
    a.download = `${base}-edited.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Exported ${a.download}`);
  } catch (err) {
    console.error(err);
    showToast('Export failed: ' + (err.message || 'Unknown error'), true);
  } finally {
    dom.btnExport.disabled = state.pages.length === 0;
  }
}

// Initialization & Event Listeners
function init() {
  sigModal = initSignatureModal({
    showToast,
    onSignatureReady: (asset) => {
      state.pendingSignature = asset;
      state.activeTool = 'signature';
      syncToolButtons();
      updatePropertiesBar();
      rerenderAllOverlays();
      showToast('Click anywhere on a PDF page to place your signature');
    },
  });

  bindPropertiesBar();

  // File Buttons
  dom.btnOpen.addEventListener('click', () => dom.inputPdfFile.click());
  dom.btnWelcomeOpen.addEventListener('click', () => dom.inputPdfFile.click());
  dom.btnMerge.addEventListener('click', () => dom.inputMergeFile.click());

  dom.inputPdfFile.addEventListener('change', (ev) => {
    const f = ev.target.files?.[0];
    if (f) handleFileOpen(f, false);
    dom.inputPdfFile.value = '';
  });
  dom.inputMergeFile.addEventListener('change', (ev) => {
    const f = ev.target.files?.[0];
    if (f) handleFileOpen(f, true);
    dom.inputMergeFile.value = '';
  });

  dom.inputImageFile.addEventListener('change', (ev) => {
    const f = ev.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        state.pendingImage = {
          dataUrl: reader.result,
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
        state.activeTool = 'image';
        syncToolButtons();
        updatePropertiesBar();
        rerenderAllOverlays();
        showToast('Click anywhere on a PDF page to place your image');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
    dom.inputImageFile.value = '';
  });

  const startBlank = async () => {
    const bytes = await createBlankPdfBytes();
    await openPdfBytes(bytes, 'untitled.pdf');
  };
  dom.btnNew.addEventListener('click', startBlank);
  dom.btnWelcomeBlank.addEventListener('click', startBlank);

  dom.btnInsertBlank.addEventListener('click', insertBlankPage);
  dom.btnExport.addEventListener('click', handleExport);

  dom.docName.addEventListener('click', () => {
    if (state.pages.length === 0) return;
    const next = prompt('Document filename:', state.docName);
    if (next && next.trim()) {
      state.docName = next.trim().endsWith('.pdf') ? next.trim() : `${next.trim()}.pdf`;
      dom.docName.textContent = state.docName;
    }
  });

  // History
  dom.btnUndo.addEventListener('click', undo);
  dom.btnRedo.addEventListener('click', redo);

  // Zoom
  const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];
  dom.zoomSelect.addEventListener('change', () => {
    state.zoomMode = dom.zoomSelect.value;
    renderDocumentView();
  });
  dom.btnZoomIn.addEventListener('click', () => {
    const next = ZOOM_STEPS.find((z) => z > state.zoom + 0.01) || 2;
    state.zoomMode = String(next);
    dom.zoomSelect.value = state.zoomMode;
    renderDocumentView();
  });
  dom.btnZoomOut.addEventListener('click', () => {
    const prev = [...ZOOM_STEPS].reverse().find((z) => z < state.zoom - 0.01) || 0.5;
    state.zoomMode = String(prev);
    dom.zoomSelect.value = state.zoomMode;
    renderDocumentView();
  });

  // Page Navigation
  dom.btnPrevPage.addEventListener('click', () => scrollToPage(state.currentPageIndex - 1));
  dom.btnNextPage.addEventListener('click', () => scrollToPage(state.currentPageIndex + 1));
  dom.pageInput.addEventListener('change', () => {
    const val = parseInt(dom.pageInput.value, 10);
    if (!Number.isNaN(val)) {
      scrollToPage(Math.max(0, Math.min(state.pages.length - 1, val - 1)));
    }
  });

  // Sidebar Toggle
  dom.btnToggleSidebar.addEventListener('click', () => {
    dom.sidebar.classList.toggle('collapsed');
  });

  // Tool Rail
  dom.toolBtns.forEach((btn) => {
    btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
  });

  // Drag & Drop PDF onto Viewport
  dom.viewport.addEventListener('dragover', (ev) => {
    if (ev.dataTransfer?.types?.includes('Files')) {
      ev.preventDefault();
      dom.viewport.classList.add('drag-active');
    }
  });
  dom.viewport.addEventListener('dragleave', (ev) => {
    if (ev.target === dom.viewport) {
      dom.viewport.classList.remove('drag-active');
    }
  });
  dom.viewport.addEventListener('drop', (ev) => {
    dom.viewport.classList.remove('drag-active');
    const file = ev.dataTransfer?.files?.[0];
    if (file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
      ev.preventDefault();
      handleFileOpen(file, false);
    }
  });

  // Global Keyboard Shortcuts
  window.addEventListener('keydown', (ev) => {
    const activeTag = document.activeElement?.tagName;
    const isEditingField =
      activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT';

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'o') {
      ev.preventDefault();
      dom.inputPdfFile.click();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') {
      ev.preventDefault();
      handleExport();
      return;
    }
    if (isEditingField) return;

    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
      ev.preventDefault();
      if (ev.shiftKey) redo();
      else undo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
      ev.preventDefault();
      redo();
      return;
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'd' && state.selectedAnnotationId) {
      ev.preventDefault();
      duplicateSelectedAnnotation();
      return;
    }
    if ((ev.key === 'Delete' || ev.key === 'Backspace') && state.selectedAnnotationId) {
      ev.preventDefault();
      deleteSelectedAnnotation();
      return;
    }

    const shortcutMap = {
      v: 'select',
      t: 'text',
      w: 'whiteout',
      h: 'highlight',
      d: 'draw',
      s: 'shape',
      g: 'signature',
      i: 'image',
    };
    const tool = shortcutMap[ev.key.toLowerCase()];
    if (tool && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      setActiveTool(tool);
    }
  });

  updateHeaderControls();
}

init();
