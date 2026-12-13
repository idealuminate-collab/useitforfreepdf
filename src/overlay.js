import {
  state,
  uid,
  createSnapshot,
  getPageAnnotations,
  getPageVisualSize,
  findAnnotation,
} from './state.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function cssFontFamily(family) {
  if (family === 'TimesRoman') return '"Times New Roman", Times, Georgia, serif';
  if (family === 'Courier') return '"Courier New", Courier, monospace';
  return 'Helvetica, Arial, sans-serif';
}

export function getAnnotationBounds(ann) {
  if (ann.type === 'draw' && ann.points && ann.points.length > 0) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of ann.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const pad = Math.max(4, (ann.strokeWidth || 3) / 2);
    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(12, maxX - minX + pad * 2),
      h: Math.max(12, maxY - minY + pad * 2),
    };
  }
  if (ann.type === 'shape' && (ann.shapeKind === 'line' || ann.shapeKind === 'arrow')) {
    const minX = Math.min(ann.x1, ann.x2);
    const minY = Math.min(ann.y1, ann.y2);
    const maxX = Math.max(ann.x1, ann.x2);
    const maxY = Math.max(ann.y1, ann.y2);
    const pad = 4;
    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(12, maxX - minX + pad * 2),
      h: Math.max(12, maxY - minY + pad * 2),
    };
  }
  return { x: ann.x, y: ann.y, w: ann.w, h: ann.h };
}

function moveAnnotation(ann, dx, dy) {
  if (ann.type === 'draw' && ann.points) {
    ann.points = ann.points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
  } else if (ann.type === 'shape' && (ann.shapeKind === 'line' || ann.shapeKind === 'arrow')) {
    ann.x1 += dx;
    ann.y1 += dy;
    ann.x2 += dx;
    ann.y2 += dy;
  } else {
    ann.x += dx;
    ann.y += dy;
  }
}

function resizeAnnotation(ann, origBounds, newBounds, origAnn) {
  if (ann.type === 'draw' && origAnn.points) {
    const sx = origBounds.w > 0 ? newBounds.w / origBounds.w : 1;
    const sy = origBounds.h > 0 ? newBounds.h / origBounds.h : 1;
    ann.points = origAnn.points.map((p) => ({
      x: newBounds.x + (p.x - origBounds.x) * sx,
      y: newBounds.y + (p.y - origBounds.y) * sy,
    }));
  } else if (ann.type === 'shape' && (ann.shapeKind === 'line' || ann.shapeKind === 'arrow')) {
    const sx = origBounds.w > 0 ? newBounds.w / origBounds.w : 1;
    const sy = origBounds.h > 0 ? newBounds.h / origBounds.h : 1;
    ann.x1 = newBounds.x + (origAnn.x1 - origBounds.x) * sx;
    ann.y1 = newBounds.y + (origAnn.y1 - origBounds.y) * sy;
    ann.x2 = newBounds.x + (origAnn.x2 - origBounds.x) * sx;
    ann.y2 = newBounds.y + (origAnn.y2 - origBounds.y) * sy;
  } else {
    ann.x = newBounds.x;
    ann.y = newBounds.y;
    ann.w = newBounds.w;
    ann.h = newBounds.h;
  }
}

function cloneAnnotation(ann) {
  return {
    ...ann,
    points: ann.points ? ann.points.map((p) => ({ ...p })) : undefined,
  };
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Render all annotations for a single page onto its .page-overlay element.
 */
export function renderPageOverlay(pageModel, overlayEl, callbacks) {
  const zoom = state.zoom;
  const anns = getPageAnnotations(pageModel.id);
  const { width: pageW, height: pageH } = getPageVisualSize(pageModel);

  overlayEl.innerHTML = '';
  overlayEl.className = 'page-overlay';
  if (state.activeTool === 'text') {
    overlayEl.classList.add('cursor-text');
  } else if (state.activeTool === 'select') {
    overlayEl.classList.add('cursor-default');
  } else {
    overlayEl.classList.add('cursor-crosshair');
  }

  // SVG layer for vector graphics (whiteout, highlight, shapes, freehand)
  const svg = createSvgEl('svg', {
    class: 'overlay-svg',
    viewBox: `0 0 ${pageW} ${pageH}`,
    preserveAspectRatio: 'none',
  });
  overlayEl.appendChild(svg);

  for (const ann of anns) {
    if (ann.type === 'whiteout' || ann.type === 'highlight') {
      const rect = createSvgEl('rect', {
        x: ann.x,
        y: ann.y,
        width: ann.w,
        height: ann.h,
        fill: ann.color || (ann.type === 'whiteout' ? '#ffffff' : '#facc15'),
        'fill-opacity': ann.opacity ?? 1,
        'data-ann-id': ann.id,
        style: state.activeTool === 'select' ? 'pointer-events:all;cursor:move;' : 'pointer-events:none;',
      });
      svg.appendChild(rect);
    } else if (ann.type === 'shape') {
      const g = createSvgEl('g', {
        'data-ann-id': ann.id,
        opacity: ann.opacity ?? 1,
        style: state.activeTool === 'select' ? 'pointer-events:all;cursor:move;' : 'pointer-events:none;',
      });
      const stroke = ann.color || '#dc2626';
      const sw = ann.strokeWidth || 2;
      const fill = ann.fillEnabled ? (ann.fillColor || '#ffffff') : 'none';

      if (ann.shapeKind === 'rect') {
        g.appendChild(
          createSvgEl('rect', {
            x: ann.x,
            y: ann.y,
            width: ann.w,
            height: ann.h,
            stroke,
            'stroke-width': sw,
            fill,
          })
        );
      } else if (ann.shapeKind === 'ellipse') {
        g.appendChild(
          createSvgEl('ellipse', {
            cx: ann.x + ann.w / 2,
            cy: ann.y + ann.h / 2,
            rx: Math.max(1, ann.w / 2),
            ry: Math.max(1, ann.h / 2),
            stroke,
            'stroke-width': sw,
            fill,
          })
        );
      } else if (ann.shapeKind === 'line' || ann.shapeKind === 'arrow') {
        // Invisible wide hit area
        g.appendChild(
          createSvgEl('line', {
            x1: ann.x1,
            y1: ann.y1,
            x2: ann.x2,
            y2: ann.y2,
            stroke: 'transparent',
            'stroke-width': Math.max(12, sw + 8),
          })
        );
        g.appendChild(
          createSvgEl('line', {
            x1: ann.x1,
            y1: ann.y1,
            x2: ann.x2,
            y2: ann.y2,
            stroke,
            'stroke-width': sw,
            'stroke-linecap': 'round',
          })
        );
        if (ann.shapeKind === 'arrow') {
          const dx = ann.x2 - ann.x1;
          const dy = ann.y2 - ann.y1;
          const angle = Math.atan2(dy, dx);
          const headLen = Math.max(10, sw * 4);
          const spread = Math.PI / 6;
          const lx = ann.x2 - headLen * Math.cos(angle - spread);
          const ly = ann.y2 - headLen * Math.sin(angle - spread);
          const rx = ann.x2 - headLen * Math.cos(angle + spread);
          const ry = ann.y2 - headLen * Math.sin(angle + spread);
          g.appendChild(
            createSvgEl('path', {
              d: `M ${lx} ${ly} L ${ann.x2} ${ann.y2} L ${rx} ${ry}`,
              fill: 'none',
              stroke,
              'stroke-width': sw,
              'stroke-linecap': 'round',
              'stroke-linejoin': 'round',
            })
          );
        }
      }
      svg.appendChild(g);
    } else if (ann.type === 'draw' && ann.points && ann.points.length > 0) {
      const g = createSvgEl('g', {
        'data-ann-id': ann.id,
        opacity: ann.opacity ?? 1,
        style: state.activeTool === 'select' ? 'pointer-events:all;cursor:move;' : 'pointer-events:none;',
      });
      const stroke = ann.color || '#111827';
      const sw = ann.strokeWidth || 3;
      if (ann.points.length === 1) {
        g.appendChild(
          createSvgEl('circle', {
            cx: ann.points[0].x,
            cy: ann.points[0].y,
            r: Math.max(2, sw / 2),
            fill: stroke,
          })
        );
      } else {
        const d = ann.points
          .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
          .join(' ');
        // Wide invisible hit path
        g.appendChild(
          createSvgEl('path', {
            d,
            fill: 'none',
            stroke: 'transparent',
            'stroke-width': Math.max(14, sw + 8),
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          })
        );
        g.appendChild(
          createSvgEl('path', {
            d,
            fill: 'none',
            stroke,
            'stroke-width': sw,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          })
        );
      }
      svg.appendChild(g);
    } else if (ann.type === 'text') {
      const node = document.createElement('div');
      node.className = 'ann-node';
      node.dataset.annId = ann.id;
      node.style.left = `${ann.x * zoom}px`;
      node.style.top = `${ann.y * zoom}px`;
      node.style.width = `${ann.w * zoom}px`;
      node.style.height = `${ann.h * zoom}px`;
      node.style.opacity = String(ann.opacity ?? 1);
      if (ann.bgEnabled) {
        node.style.background = ann.bgColor || '#ffffff';
      }

      if (state.editingTextId === ann.id) {
        const textarea = document.createElement('textarea');
        textarea.className = 'ann-text-editor';
        textarea.value = ann.text || '';
        textarea.placeholder = 'Type text...';
        textarea.style.fontFamily = cssFontFamily(ann.fontFamily);
        textarea.style.fontSize = `${(ann.fontSize || 16) * zoom}px`;
        textarea.style.fontWeight = ann.bold ? '700' : '400';
        textarea.style.fontStyle = ann.italic ? 'italic' : 'normal';
        textarea.style.color = ann.color || '#111827';
        textarea.style.padding = `${2 * zoom}px ${4 * zoom}px`;

        const commitEdit = () => {
          if (state.editingTextId !== ann.id) return;
          const nextText = textarea.value;
          state.editingTextId = null;
          if (!nextText.trim()) {
            // Remove empty newly created text box
            const list = getPageAnnotations(pageModel.id);
            const idx = list.findIndex((a) => a.id === ann.id);
            if (idx !== -1) list.splice(idx, 1);
            if (state.selectedAnnotationId === ann.id) {
              state.selectedAnnotationId = null;
            }
          } else if (nextText !== ann.text) {
            const snap = createSnapshot();
            ann.text = nextText;
            // Auto-expand height if text overflows
            const neededH = textarea.scrollHeight / zoom;
            if (neededH > ann.h) ann.h = Math.ceil(neededH + 4);
            state.undoStack.push(snap);
            state.redoStack = [];
          }
          callbacks.onOverlayChanged(pageModel.id);
        };

        textarea.addEventListener('blur', commitEdit);
        textarea.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Escape') {
            commitEdit();
          }
        });
        textarea.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        node.appendChild(textarea);
        overlayEl.appendChild(node);
        requestAnimationFrame(() => {
          textarea.focus();
          textarea.selectionStart = textarea.value.length;
        });
      } else {
        const content = document.createElement('div');
        content.className = 'ann-text-content';
        content.textContent = ann.text || '';
        content.style.fontFamily = cssFontFamily(ann.fontFamily);
        content.style.fontSize = `${(ann.fontSize || 16) * zoom}px`;
        content.style.fontWeight = ann.bold ? '700' : '400';
        content.style.fontStyle = ann.italic ? 'italic' : 'normal';
        content.style.color = ann.color || '#111827';
        content.style.padding = `${2 * zoom}px ${4 * zoom}px`;
        node.appendChild(content);

        node.addEventListener('dblclick', (ev) => {
          ev.stopPropagation();
          state.activeTool = 'select';
          state.selectedAnnotationId = ann.id;
          state.selectedPageId = pageModel.id;
          state.editingTextId = ann.id;
          callbacks.onSelectionChanged();
          renderPageOverlay(pageModel, overlayEl, callbacks);
        });
        overlayEl.appendChild(node);
      }
    } else if (ann.type === 'image' || ann.type === 'signature') {
      const node = document.createElement('div');
      node.className = 'ann-node';
      node.dataset.annId = ann.id;
      node.style.left = `${ann.x * zoom}px`;
      node.style.top = `${ann.y * zoom}px`;
      node.style.width = `${ann.w * zoom}px`;
      node.style.height = `${ann.h * zoom}px`;
      node.style.opacity = String(ann.opacity ?? 1);

      const img = document.createElement('img');
      img.className = 'ann-image-el';
      img.src = ann.dataUrl;
      img.alt = ann.type === 'signature' ? 'Signature' : 'Inserted image';
      img.draggable = false;
      node.appendChild(img);
      overlayEl.appendChild(node);
    }
  }

  // Render selection box & resize handles if an annotation on this page is selected
  if (state.selectedAnnotationId && state.editingTextId !== state.selectedAnnotationId) {
    const selected = anns.find((a) => a.id === state.selectedAnnotationId);
    if (selected) {
      const b = getAnnotationBounds(selected);
      const selBox = document.createElement('div');
      selBox.className = 'ann-node selected';
      selBox.dataset.annId = selected.id;
      selBox.style.left = `${b.x * zoom}px`;
      selBox.style.top = `${b.y * zoom}px`;
      selBox.style.width = `${b.w * zoom}px`;
      selBox.style.height = `${b.h * zoom}px`;

      for (const dir of ['nw', 'ne', 'sw', 'se']) {
        const handle = document.createElement('div');
        handle.className = `resize-handle ${dir}`;
        handle.dataset.resizeDir = dir;
        selBox.appendChild(handle);
      }
      overlayEl.appendChild(selBox);
    }
  }

  // Attach interactive pointer handler
  overlayEl.onpointerdown = (ev) => handleOverlayPointerDown(ev, pageModel, overlayEl, svg, callbacks);
}

function getPtFromEvent(ev, overlayEl, pageW, pageH) {
  const rect = overlayEl.getBoundingClientRect();
  const zoom = state.zoom;
  const x = Math.max(0, Math.min(pageW, (ev.clientX - rect.left) / zoom));
  const y = Math.max(0, Math.min(pageH, (ev.clientY - rect.top) / zoom));
  return { x, y };
}

function handleOverlayPointerDown(ev, pageModel, overlayEl, svg, callbacks) {
  if (ev.button !== 0) return;
  const pageIdx = state.pages.findIndex((p) => p.id === pageModel.id);
  if (pageIdx !== -1 && state.currentPageIndex !== pageIdx) {
    state.currentPageIndex = pageIdx;
    callbacks.onPageFocused(pageIdx);
  }

  // Commit any active text editor first; if clicking outside while editing text, just commit and stop
  if (state.editingTextId) {
    const activeEditor = document.querySelector('.ann-text-editor');
    if (activeEditor) activeEditor.blur();
    if (state.activeTool === 'text') return;
  }

  const { width: pageW, height: pageH } = getPageVisualSize(pageModel);
  const startPt = getPtFromEvent(ev, overlayEl, pageW, pageH);
  const tool = state.activeTool;

  // 1. Check resize handle hit
  const resizeHandle = ev.target.closest('.resize-handle');
  if (resizeHandle && state.selectedAnnotationId) {
    const found = findAnnotation(state.selectedAnnotationId);
    if (found && found.pageId === pageModel.id) {
      ev.preventDefault();
      ev.stopPropagation();
      startResizeInteraction(ev, resizeHandle.dataset.resizeDir, found.ann, pageModel, overlayEl, callbacks, startPt, pageW, pageH);
      return;
    }
  }

  // 2. If select tool (or clicking directly on an existing annotation while in select tool)
  if (tool === 'select') {
    const hitTarget = ev.target.closest('[data-ann-id]');
    if (hitTarget) {
      const annId = hitTarget.dataset.annId;
      const list = getPageAnnotations(pageModel.id);
      const ann = list.find((a) => a.id === annId);
      if (ann) {
        ev.preventDefault();
        state.selectedAnnotationId = ann.id;
        state.selectedPageId = pageModel.id;
        callbacks.onSelectionChanged();
        startMoveInteraction(ev, ann, pageModel, overlayEl, callbacks, startPt, pageW, pageH);
        return;
      }
    }
    // Clicked empty space -> deselect
    if (state.selectedAnnotationId !== null) {
      state.selectedAnnotationId = null;
      state.selectedPageId = null;
      callbacks.onSelectionChanged();
      renderPageOverlay(pageModel, overlayEl, callbacks);
    }
    return;
  }

  // 3. Text tool -> place new text box and immediately open editor
  if (tool === 'text') {
    ev.preventDefault();
    const s = state.toolSettings;
    const boxW = Math.min(220, Math.max(80, pageW - startPt.x - 10));
    const boxH = Math.max(30, s.fontSize * 1.8);
    const ann = {
      id: uid('ann'),
      type: 'text',
      x: Math.min(startPt.x, pageW - boxW),
      y: Math.min(startPt.y, pageH - boxH),
      w: boxW,
      h: boxH,
      text: '',
      fontFamily: s.fontFamily,
      fontSize: s.fontSize,
      bold: s.bold,
      italic: s.italic,
      color: s.color,
      bgEnabled: s.fillEnabled,
      bgColor: s.fillColor,
      opacity: s.opacity,
    };
    const preSnap = createSnapshot();
    getPageAnnotations(pageModel.id).push(ann);
    state.undoStack.push(preSnap);
    state.redoStack = [];
    state.selectedAnnotationId = ann.id;
    state.selectedPageId = pageModel.id;
    state.editingTextId = ann.id;
    callbacks.onSelectionChanged();
    renderPageOverlay(pageModel, overlayEl, callbacks);
    return;
  }

  // 4. Signature / Image stamp placement
  if (tool === 'signature' || tool === 'image') {
    const asset = tool === 'signature' ? state.pendingSignature : state.pendingImage;
    if (!asset) {
      callbacks.onNeedAsset(tool);
      return;
    }
    ev.preventDefault();
    const maxDefaultW = tool === 'signature' ? 170 : 220;
    const aspect = asset.width && asset.height ? asset.width / asset.height : 2.2;
    const w = Math.min(maxDefaultW, pageW * 0.6);
    const h = w / aspect;
    const x = Math.max(4, Math.min(pageW - w - 4, startPt.x - w / 2));
    const y = Math.max(4, Math.min(pageH - h - 4, startPt.y - h / 2));

    const preSnap = createSnapshot();
    const ann = {
      id: uid('ann'),
      type: tool,
      x,
      y,
      w,
      h,
      dataUrl: asset.dataUrl,
      opacity: 1,
    };
    getPageAnnotations(pageModel.id).push(ann);
    state.undoStack.push(preSnap);
    state.redoStack = [];
    state.selectedAnnotationId = ann.id;
    state.selectedPageId = pageModel.id;
    state.activeTool = 'select';
    callbacks.onToolAutoSwitched();
    callbacks.onOverlayChanged(pageModel.id);
    return;
  }

  // 5. Freehand draw tool
  if (tool === 'draw') {
    ev.preventDefault();
    startFreehandDraw(ev, pageModel, overlayEl, svg, callbacks, startPt, pageW, pageH);
    return;
  }

  // 6. Box/Line drag-to-create tools (whiteout, highlight, shape)
  if (tool === 'whiteout' || tool === 'highlight' || tool === 'shape') {
    ev.preventDefault();
    startBoxOrShapeDraw(ev, tool, pageModel, overlayEl, svg, callbacks, startPt, pageW, pageH);
  }
}

function startMoveInteraction(downEv, ann, pageModel, overlayEl, callbacks, startPt, pageW, pageH) {
  const preSnap = createSnapshot();
  const origAnn = cloneAnnotation(ann);
  const origBounds = getAnnotationBounds(origAnn);
  let moved = false;

  // Ensure selection outline is visible immediately
  renderPageOverlay(pageModel, overlayEl, callbacks);

  const onMove = (ev) => {
    const pt = getPtFromEvent(ev, overlayEl, pageW, pageH);
    let dx = pt.x - startPt.x;
    let dy = pt.y - startPt.y;
    // Clamp inside page
    dx = Math.max(-origBounds.x, Math.min(pageW - (origBounds.x + origBounds.w), dx));
    dy = Math.max(-origBounds.y, Math.min(pageH - (origBounds.y + origBounds.h), dy));
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) moved = true;

    const reset = cloneAnnotation(origAnn);
    moveAnnotation(reset, dx, dy);
    Object.assign(ann, reset);
    renderPageOverlay(pageModel, overlayEl, callbacks);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    if (moved) {
      state.undoStack.push(preSnap);
      state.redoStack = [];
      callbacks.onOverlayChanged(pageModel.id);
    }
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function startResizeInteraction(downEv, dir, ann, pageModel, overlayEl, callbacks, startPt, pageW, pageH) {
  const preSnap = createSnapshot();
  const origAnn = cloneAnnotation(ann);
  const origBounds = getAnnotationBounds(origAnn);
  const keepAspect = ann.type === 'image' || ann.type === 'signature';
  const aspect = origBounds.h > 0 ? origBounds.w / origBounds.h : 1;
  let resized = false;

  const onMove = (ev) => {
    const pt = getPtFromEvent(ev, overlayEl, pageW, pageH);
    let left = origBounds.x;
    let top = origBounds.y;
    let right = origBounds.x + origBounds.w;
    let bottom = origBounds.y + origBounds.h;

    if (dir.includes('w')) left = Math.min(right - 14, Math.max(0, pt.x));
    if (dir.includes('e')) right = Math.max(left + 14, Math.min(pageW, pt.x));
    if (dir.includes('n')) top = Math.min(bottom - 14, Math.max(0, pt.y));
    if (dir.includes('s')) bottom = Math.max(top + 14, Math.min(pageH, pt.y));

    let w = right - left;
    let h = bottom - top;

    if (keepAspect) {
      h = Math.max(12, w / aspect);
      if (dir.includes('n')) {
        top = bottom - h;
      }
    }

    resized = true;
    resizeAnnotation(ann, origBounds, { x: left, y: top, w, h }, origAnn);
    renderPageOverlay(pageModel, overlayEl, callbacks);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    if (resized) {
      state.undoStack.push(preSnap);
      state.redoStack = [];
      callbacks.onOverlayChanged(pageModel.id);
    }
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function startFreehandDraw(downEv, pageModel, overlayEl, svg, callbacks, startPt, pageW, pageH) {
  const s = state.toolSettings;
  const points = [startPt];
  const path = createSvgEl('path', {
    d: `M ${startPt.x} ${startPt.y}`,
    fill: 'none',
    stroke: s.color,
    'stroke-width': s.strokeWidth,
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    opacity: s.opacity,
  });
  svg.appendChild(path);

  const onMove = (ev) => {
    const pt = getPtFromEvent(ev, overlayEl, pageW, pageH);
    const prev = points[points.length - 1];
    if (Math.hypot(pt.x - prev.x, pt.y - prev.y) < 1.5) return;
    points.push(pt);
    const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ');
    path.setAttribute('d', d);
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    const preSnap = createSnapshot();
    const ann = {
      id: uid('ann'),
      type: 'draw',
      points,
      color: s.color,
      strokeWidth: s.strokeWidth,
      opacity: s.opacity,
    };
    getPageAnnotations(pageModel.id).push(ann);
    state.undoStack.push(preSnap);
    state.redoStack = [];
    state.selectedAnnotationId = ann.id;
    state.selectedPageId = pageModel.id;
    callbacks.onOverlayChanged(pageModel.id);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function startBoxOrShapeDraw(downEv, tool, pageModel, overlayEl, svg, callbacks, startPt, pageW, pageH) {
  const s = state.toolSettings;
  const isLineLike = tool === 'shape' && (s.shapeKind === 'line' || s.shapeKind === 'arrow');

  let previewEl;
  if (isLineLike) {
    previewEl = createSvgEl('line', {
      x1: startPt.x,
      y1: startPt.y,
      x2: startPt.x,
      y2: startPt.y,
      stroke: s.color,
      'stroke-width': s.strokeWidth,
      'stroke-linecap': 'round',
      opacity: s.opacity,
    });
  } else if (tool === 'shape' && s.shapeKind === 'ellipse') {
    previewEl = createSvgEl('ellipse', {
      cx: startPt.x,
      cy: startPt.y,
      rx: 1,
      ry: 1,
      stroke: s.color,
      'stroke-width': s.strokeWidth,
      fill: s.fillEnabled ? s.fillColor : 'none',
      opacity: s.opacity,
    });
  } else {
    const fill =
      tool === 'whiteout'
        ? s.whiteoutColor
        : tool === 'highlight'
        ? s.highlightColor
        : s.fillEnabled
        ? s.fillColor
        : 'none';
    const opacity = tool === 'highlight' ? 0.38 : tool === 'whiteout' ? 1 : s.opacity;
    previewEl = createSvgEl('rect', {
      x: startPt.x,
      y: startPt.y,
      width: 1,
      height: 1,
      fill,
      stroke: tool === 'shape' ? s.color : 'none',
      'stroke-width': tool === 'shape' ? s.strokeWidth : 0,
      opacity,
    });
  }
  svg.appendChild(previewEl);

  let lastPt = startPt;

  const onMove = (ev) => {
    lastPt = getPtFromEvent(ev, overlayEl, pageW, pageH);
    if (isLineLike) {
      previewEl.setAttribute('x2', lastPt.x);
      previewEl.setAttribute('y2', lastPt.y);
    } else {
      const x = Math.min(startPt.x, lastPt.x);
      const y = Math.min(startPt.y, lastPt.y);
      const w = Math.abs(lastPt.x - startPt.x);
      const h = Math.abs(lastPt.y - startPt.y);
      if (tool === 'shape' && s.shapeKind === 'ellipse') {
        previewEl.setAttribute('cx', x + w / 2);
        previewEl.setAttribute('cy', y + h / 2);
        previewEl.setAttribute('rx', Math.max(1, w / 2));
        previewEl.setAttribute('ry', Math.max(1, h / 2));
      } else {
        previewEl.setAttribute('x', x);
        previewEl.setAttribute('y', y);
        previewEl.setAttribute('width', w);
        previewEl.setAttribute('height', h);
      }
    }
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);

    const dx = lastPt.x - startPt.x;
    const dy = lastPt.y - startPt.y;
    const dist = Math.hypot(dx, dy);

    // If user clicked without dragging, provide a sensible default size for highlight/whiteout/rect
    let x = Math.min(startPt.x, lastPt.x);
    let y = Math.min(startPt.y, lastPt.y);
    let w = Math.abs(dx);
    let h = Math.abs(dy);

    if (dist < 4) {
      if (isLineLike) {
        lastPt = { x: Math.min(pageW, startPt.x + 120), y: startPt.y };
      } else {
        w = tool === 'highlight' ? 140 : 110;
        h = tool === 'highlight' ? 20 : 32;
        x = Math.min(startPt.x, pageW - w);
        y = Math.min(startPt.y, pageH - h);
      }
    }

    const preSnap = createSnapshot();
    let ann;
    if (tool === 'whiteout') {
      ann = {
        id: uid('ann'),
        type: 'whiteout',
        x,
        y,
        w: Math.max(8, w),
        h: Math.max(8, h),
        color: s.whiteoutColor,
        opacity: 1,
      };
    } else if (tool === 'highlight') {
      ann = {
        id: uid('ann'),
        type: 'highlight',
        x,
        y,
        w: Math.max(8, w),
        h: Math.max(8, h),
        color: s.highlightColor,
        opacity: 0.38,
      };
    } else if (isLineLike) {
      ann = {
        id: uid('ann'),
        type: 'shape',
        shapeKind: s.shapeKind,
        x1: startPt.x,
        y1: startPt.y,
        x2: lastPt.x,
        y2: lastPt.y,
        color: s.color,
        strokeWidth: s.strokeWidth,
        opacity: s.opacity,
      };
    } else {
      ann = {
        id: uid('ann'),
        type: 'shape',
        shapeKind: s.shapeKind,
        x,
        y,
        w: Math.max(8, w),
        h: Math.max(8, h),
        color: s.color,
        strokeWidth: s.strokeWidth,
        fillEnabled: s.fillEnabled,
        fillColor: s.fillColor,
        opacity: s.opacity,
      };
    }

    getPageAnnotations(pageModel.id).push(ann);
    state.undoStack.push(preSnap);
    state.redoStack = [];
    state.selectedAnnotationId = ann.id;
    state.selectedPageId = pageModel.id;
    callbacks.onOverlayChanged(pageModel.id);
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}
