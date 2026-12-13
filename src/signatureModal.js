import { state, uid } from './state.js';

function trimCanvasToPng(srcCanvas) {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, w, h).data;

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const alpha = imgData[(y * w + x) * 4 + 3];
      if (alpha > 8) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX || maxY < minY) return null;

  const pad = 8;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad);
  maxY = Math.min(h - 1, maxY + pad);

  const outW = maxX - minX + 1;
  const outH = maxY - minY + 1;
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  out.getContext('2d').drawImage(srcCanvas, minX, minY, outW, outH, 0, 0, outW, outH);
  return {
    dataUrl: out.toDataURL('image/png'),
    width: outW,
    height: outH,
  };
}

export function initSignatureModal({ onSignatureReady, showToast }) {
  const modal = document.getElementById('signature-modal');
  const btnClose = document.getElementById('btn-close-sig-modal');
  const btnCancel = document.getElementById('btn-cancel-sig');
  const btnUse = document.getElementById('btn-use-sig');
  const tabs = modal.querySelectorAll('.modal-tab');
  const panes = {
    draw: document.getElementById('sig-tab-draw'),
    type: document.getElementById('sig-tab-type'),
    upload: document.getElementById('sig-tab-upload'),
  };

  // Draw tab
  const drawCanvas = document.getElementById('sig-draw-canvas');
  const drawCtx = drawCanvas.getContext('2d');
  const btnClearPad = document.getElementById('btn-clear-sig-pad');
  const colorBtns = modal.querySelectorAll('[data-sig-color]');
  let sigColor = '#111827';
  let drawing = false;
  let lastPt = null;

  // Type tab
  const typeInput = document.getElementById('sig-type-input');
  const typeCanvas = document.getElementById('sig-type-preview');
  const typeCtx = typeCanvas.getContext('2d');
  const fontBtns = modal.querySelectorAll('[data-sig-font]');
  let sigFont = 'italic 42px Georgia, serif';

  // Upload tab
  const btnPickImg = document.getElementById('btn-pick-sig-image');
  const inputSigImg = document.getElementById('input-sig-image');
  const uploadPreview = document.getElementById('sig-upload-preview');
  let uploadedAsset = null;

  // Saved section
  const savedSection = document.getElementById('saved-sigs-section');
  const savedList = document.getElementById('saved-sigs-list');

  let activeTab = 'draw';

  function setTab(tabName) {
    activeTab = tabName;
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.sigTab === tabName));
    Object.entries(panes).forEach(([k, el]) => {
      el.hidden = k !== tabName;
      el.classList.toggle('active', k === tabName);
    });
  }

  tabs.forEach((t) => {
    t.addEventListener('click', () => setTab(t.dataset.sigTab));
  });

  // Draw Pad interactions
  function clearDrawPad() {
    drawCtx.clearRect(0, 0, drawCanvas.width, drawCanvas.height);
  }

  function getCanvasPt(ev, canvas) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
      y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  drawCanvas.addEventListener('pointerdown', (ev) => {
    drawing = true;
    drawCanvas.setPointerCapture(ev.pointerId);
    lastPt = getCanvasPt(ev, drawCanvas);
    drawCtx.fillStyle = sigColor;
    drawCtx.beginPath();
    drawCtx.arc(lastPt.x, lastPt.y, 1.5, 0, Math.PI * 2);
    drawCtx.fill();
  });

  drawCanvas.addEventListener('pointermove', (ev) => {
    if (!drawing || !lastPt) return;
    const pt = getCanvasPt(ev, drawCanvas);
    drawCtx.strokeStyle = sigColor;
    drawCtx.lineWidth = 3;
    drawCtx.lineCap = 'round';
    drawCtx.lineJoin = 'round';
    drawCtx.beginPath();
    drawCtx.moveTo(lastPt.x, lastPt.y);
    drawCtx.lineTo(pt.x, pt.y);
    drawCtx.stroke();
    lastPt = pt;
  });

  const endDraw = () => {
    drawing = false;
    lastPt = null;
  };
  drawCanvas.addEventListener('pointerup', endDraw);
  drawCanvas.addEventListener('pointercancel', endDraw);

  btnClearPad.addEventListener('click', clearDrawPad);

  colorBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      sigColor = btn.dataset.sigColor;
      colorBtns.forEach((b) => b.classList.toggle('active', b === btn));
      renderTypedPreview();
    });
  });

  // Type Tab interactions
  function renderTypedPreview() {
    typeCtx.clearRect(0, 0, typeCanvas.width, typeCanvas.height);
    const val = typeInput.value.trim();
    if (!val) return;
    typeCtx.fillStyle = sigColor;
    typeCtx.font = sigFont;
    typeCtx.textAlign = 'center';
    typeCtx.textBaseline = 'middle';
    typeCtx.fillText(val, typeCanvas.width / 2, typeCanvas.height / 2, typeCanvas.width - 32);
  }

  typeInput.addEventListener('input', renderTypedPreview);
  fontBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      sigFont = btn.dataset.sigFont;
      fontBtns.forEach((b) => b.classList.toggle('active', b === btn));
      renderTypedPreview();
    });
  });

  // Upload Tab interactions
  btnPickImg.addEventListener('click', () => inputSigImg.click());
  inputSigImg.addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        uploadedAsset = {
          dataUrl: reader.result,
          width: img.naturalWidth,
          height: img.naturalHeight,
        };
        uploadPreview.src = reader.result;
        uploadPreview.hidden = false;
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    inputSigImg.value = '';
  });

  function renderSavedSignatures() {
    savedList.innerHTML = '';
    if (state.savedSignatures.length === 0) {
      savedSection.hidden = true;
      return;
    }
    savedSection.hidden = false;
    for (const sig of state.savedSignatures) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'saved-sig-item';
      item.title = 'Click to place this signature';
      const img = document.createElement('img');
      img.src = sig.dataUrl;
      img.alt = 'Saved signature';
      item.appendChild(img);
      item.addEventListener('click', () => {
        close();
        onSignatureReady({ dataUrl: sig.dataUrl, width: sig.width, height: sig.height });
      });
      savedList.appendChild(item);
    }
  }

  function close() {
    modal.hidden = true;
  }

  function open() {
    renderSavedSignatures();
    renderTypedPreview();
    modal.hidden = false;
  }

  btnClose.addEventListener('click', close);
  btnCancel.addEventListener('click', close);
  modal.addEventListener('click', (ev) => {
    if (ev.target === modal) close();
  });

  btnUse.addEventListener('click', () => {
    let asset = null;
    if (activeTab === 'draw') {
      asset = trimCanvasToPng(drawCanvas);
      if (!asset) {
        showToast('Please draw your signature first.', true);
        return;
      }
    } else if (activeTab === 'type') {
      if (!typeInput.value.trim()) {
        showToast('Please type your signature first.', true);
        return;
      }
      renderTypedPreview();
      asset = trimCanvasToPng(typeCanvas);
    } else if (activeTab === 'upload') {
      if (!uploadedAsset) {
        showToast('Please choose a signature image first.', true);
        return;
      }
      asset = uploadedAsset;
    }

    if (asset) {
      state.savedSignatures.unshift({ id: uid('sig'), ...asset });
      if (state.savedSignatures.length > 6) state.savedSignatures.pop();
      close();
      onSignatureReady(asset);
    }
  });

  return { open, close };
}
