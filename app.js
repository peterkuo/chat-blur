'use strict';

// --- Constants & Safety Limits ---
const MAX_IMAGES = 6;
const IMPORT_MAX_WIDTH = 1440;
const MAX_EXPORT_PIXELS = 12000000; // Well below iOS Safari's ~16.7 MP canvas limit
const MAX_EXPORT_HEIGHT = 14000;    // Safe height below browser 16384 px limits
const MAX_UNDO = 30;
const SCHEMA_VERSION = 1;
const LANG_KEY = 'chat-blur.language';
const PREF_KEY = 'chat-blur.prefs';
const PUBLIC_URL = 'https://peterkuo.github.io/chat-blur/';

const DEFAULT_PREFS = {
  schemaVersion: SCHEMA_VERSION,
  maskStyle: 'mosaic',
  mosaicSize: 14,
  solidColor: '#5e6460',
  avatarPct: 0,
  headerPct: 0,
  headerAll: true,
  maxWidth: 1080,
  exportMode: 'single',
  showGuides: true
};

const el = id => document.getElementById(id);
const dialog = el('helpDialog');
const language = el('language');
const fileInput = el('fileInput');
const canvas = el('editorCanvas');
const ctx = canvas.getContext('2d');

// --- Language setup ---
let choice = matchLanguage(new URLSearchParams(location.search).get('lang'));
try { choice ||= matchLanguage(localStorage.getItem(LANG_KEY)); } catch {}

function currentLang() {
  return choice || detectLanguage(navigator.languages, navigator.language);
}

function t(key, vars) {
  const dict = messages[currentLang()] || messages.en;
  let str = dict[key] !== undefined ? dict[key] : (messages.en[key] || messages.en.unexpectedError);
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll('{' + k + '}', String(v));
    }
  }
  return str;
}

language.add(new Option('', 'auto'));
for (const [code, text] of Object.entries(messages)) {
  language.add(new Option(text.name, code));
}

// --- Safe Local Preferences ---
function clamp(num, min, max, fallback) {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function loadPrefs() {
  try {
    // v003 stored a single object. Keep it as the fallback for untouched keys.
    const parsed = {};
    try { Object.assign(parsed, JSON.parse(localStorage.getItem(PREF_KEY))); } catch {}
    for (const key of Object.keys(DEFAULT_PREFS)) {
      const raw = localStorage.getItem(PREF_KEY + '.' + key);
      if (raw !== null) {
        try { parsed[key] = JSON.parse(raw); } catch {}
      }
    }
    const validColors = ['#5e6460', '#252b27', '#e9e7e0', '#2f5243'];
    const validWidths = [720, 1080, 1440];
    return {
      schemaVersion: SCHEMA_VERSION,
      maskStyle: parsed.maskStyle === 'solid' ? 'solid' : 'mosaic',
      mosaicSize: Math.round(clamp(parsed.mosaicSize, 6, 32, DEFAULT_PREFS.mosaicSize)),
      solidColor: validColors.includes(parsed.solidColor) ? parsed.solidColor : DEFAULT_PREFS.solidColor,
      avatarPct: Math.round(clamp(parsed.avatarPct, 0, 28, 0) * 2) / 2,
      headerPct: Math.round(clamp(parsed.headerPct, 0, 22, 0) * 2) / 2,
      headerAll: typeof parsed.headerAll === 'boolean' ? parsed.headerAll : true,
      maxWidth: validWidths.includes(Number(parsed.maxWidth)) ? Number(parsed.maxWidth) : 1080,
      exportMode: parsed.exportMode === 'split' ? 'split' : 'single',
      showGuides: typeof parsed.showGuides === 'boolean' ? parsed.showGuides : true
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function savePreference(key) {
  if (state.isSampleSession) return;
  try {
    localStorage.setItem(PREF_KEY + '.' + key, JSON.stringify(state.prefs[key]));
  } catch {}
}

// --- Application State (images strictly in memory, never in storage) ---
let nextImgId = 1;
let nextMaskId = 1;
const state = {
  prefs: loadPrefs(),
  isSampleSession: false,
  images: [], // [{ id, name, w, h, canvas, thumbUrl, cropTop, cropBottom, boxes: [{x,y,w,h}] }]
  toolMode: 'scroll', // 'scroll' | 'draw'
  selectedBox: null,  // shared mask id across all intersected images
  draftBoxes: [],     // one fragment per intersected image
  undoStack: [],
  layout: [],         // [{ imgIdx, y, h, scale, cropTopPx, cropBottomPx }]
  previewScale: 1
};

function hasActiveWork() {
  return state.images.length > 0;
}

// --- Undo Helpers ---
function snapshotState() {
  return {
    prefs: { ...state.prefs },
    isSampleSession: state.isSampleSession,
    images: state.images.map(img => ({
      ref: img,
      cropTop: img.cropTop,
      cropBottom: img.cropBottom,
      boxes: img.boxes.map(b => ({ ...b }))
    }))
  };
}

function pushUndo() {
  state.undoStack.push(snapshotState());
  if (state.undoStack.length > MAX_UNDO) state.undoStack.shift();
  el('undoBtn').disabled = false;
}

function undo() {
  const prev = state.undoStack.pop();
  if (!prev) return;
  const previousPrefs = state.prefs;
  const wasSample = state.isSampleSession;
  state.prefs = { ...DEFAULT_PREFS, ...prev.prefs };
  state.isSampleSession = Boolean(prev.isSampleSession);
  state.images = prev.images.map(entry => {
    entry.ref.cropTop = entry.cropTop;
    entry.ref.cropBottom = entry.cropBottom;
    entry.ref.boxes = entry.boxes.map(b => ({ ...b }));
    return entry.ref;
  });
  state.selectedBox = null;
  if (!wasSample) {
    for (const key of Object.keys(DEFAULT_PREFS)) {
      if (state.prefs[key] !== previousPrefs[key]) savePreference(key);
    }
  }
  syncControlsFromState();
  renderAll();
  el('undoBtn').disabled = state.undoStack.length === 0;
  showToast(t('toastUndone'));
}

// --- Toast (R098 Top Layer via Popover API with safe fallback) ---
let toastTimer = null;
function showToast(msg) {
  const node = el('toast');
  node.textContent = msg;
  node.hidden = false;
  if (typeof node.showPopover === 'function') {
    try {
      if (node.matches(':popover-open')) node.hidePopover();
      node.showPopover();
    } catch {}
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (typeof node.hidePopover === 'function') {
      try { node.hidePopover(); } catch {}
    }
    node.hidden = true;
  }, 1900);
}

// --- Translation ---
function translate() {
  const code = currentLang();
  const dict = messages[code];
  document.documentElement.lang = code;
  document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  document.title = dict.appTitle;
  el('appTitle').textContent = dict.appTitle;
  el('version').textContent = RELEASE + ' · Beta';
  language.options[0].textContent = dict.auto;
  language.value = choice || 'auto';
  el('feedback').setAttribute('href', 'https://peterkuo.github.io/webApps/feedback/?app=chat-blur&lang=' + encodeURIComponent(code));
  for (const id of ['language', 'help', 'close']) {
    const node = el(id);
    if (node) node.setAttribute('aria-label', dict[id]);
  }
  const confirmClose = el('confirmClearClose');
  if (confirmClose) confirmClose.setAttribute('aria-label', dict.close);
  el('colorSlate').setAttribute('aria-label', dict.colorSlate);
  el('colorInk').setAttribute('aria-label', dict.colorInk);
  el('colorPaper').setAttribute('aria-label', dict.colorPaper);
  el('colorPine').setAttribute('aria-label', dict.colorPine);

  for (const node of document.querySelectorAll('[data-text]')) {
    const key = node.dataset.text;
    if (dict[key] !== undefined) node.textContent = dict[key];
  }
  updateHint();
  updateBoxBar();
  renderLists();
  updateExportMeta();
}

language.onchange = () => {
  choice = matchLanguage(language.value);
  try {
    if (choice) localStorage.setItem(LANG_KEY, choice);
    else localStorage.removeItem(LANG_KEY);
  } catch {}
  if (location.protocol !== 'file:') {
    const url = new URL(location.href);
    url.searchParams.delete('lang');
    history.replaceState(null, '', url);
  }
  translate();
};
window.addEventListener('languagechange', () => { if (!choice) translate(); });

// --- Geometry & Safe Export Plan ---
function computeExportPlan() {
  const empty = { outW: 0, totalH: 0, totalMP: 0, scaled: false, scaleFactor: 1, slices: [], parts: 0 };
  if (!state.images.length) return empty;

  const baseW = Math.min(state.prefs.maxWidth, Math.max(...state.images.map(i => i.w)));
  const rawSegments = state.images.map((img, idx) => {
    const scale = baseW / img.w;
    const scaledH = Math.max(1, Math.round(img.h * scale));
    const cropTopPx = Math.round(scaledH * (img.cropTop / 100));
    const cropBottomPx = Math.round(scaledH * (img.cropBottom / 100));
    const visH = Math.max(24, scaledH - cropTopPx - cropBottomPx);
    return { imgIdx: idx, img, w: baseW, scaledH, cropTopPx, cropBottomPx, visH };
  });

  const rawTotalH = rawSegments.reduce((sum, s) => sum + s.visH, 0);

  if (state.prefs.exportMode === 'split') {
    const maxSliceH = Math.max(200, Math.min(MAX_EXPORT_HEIGHT, Math.floor(MAX_EXPORT_PIXELS / baseW)));
    const slices = [];
    let current = [];
    let curH = 0;

    for (const seg of rawSegments) {
      // Prefer breaking on screenshot seams so chat lines are not sliced in half
      if (current.length && seg.visH <= maxSliceH && curH + seg.visH > maxSliceH) {
        slices.push({ h: curH, items: current });
        current = [];
        curH = 0;
      }
      let consumed = 0;
      while (consumed < seg.visH) {
        const remaining = seg.visH - consumed;
        const space = maxSliceH - curH;
        if (space <= 0) {
          slices.push({ h: curH, items: current });
          current = [];
          curH = 0;
          continue;
        }
        const take = Math.min(remaining, space);
        current.push({
          imgIdx: seg.imgIdx,
          img: seg.img,
          w: baseW,
          scaledH: seg.scaledH,
          cropTopPx: seg.cropTopPx,
          sliceOffsetInVis: consumed,
          takeH: take,
          destY: curH
        });
        curH += take;
        consumed += take;
      }
    }
    if (current.length) slices.push({ h: curH, items: current });
    return {
      outW: baseW,
      totalH: rawTotalH,
      totalMP: (baseW * rawTotalH) / 1000000,
      scaled: false,
      scaleFactor: 1,
      slices,
      parts: slices.length
    };
  }

  // Single PNG mode: clamp both total pixels and total height safely
  let factor = 1;
  if (rawTotalH > MAX_EXPORT_HEIGHT) {
    factor = Math.min(factor, MAX_EXPORT_HEIGHT / rawTotalH);
  }
  if (baseW * rawTotalH * factor * factor > MAX_EXPORT_PIXELS) {
    factor = Math.min(factor, Math.sqrt(MAX_EXPORT_PIXELS / (baseW * rawTotalH)));
  }
  const scaled = factor < 0.999;
  const outW = Math.max(120, Math.floor(baseW * factor));
  const items = [];
  let y = 0;
  for (const seg of rawSegments) {
    const scaledH = Math.max(1, Math.round(seg.img.h * (outW / seg.img.w)));
    const cropTopPx = Math.round(scaledH * (seg.img.cropTop / 100));
    const cropBottomPx = Math.round(scaledH * (seg.img.cropBottom / 100));
    const visH = Math.max(16, scaledH - cropTopPx - cropBottomPx);
    items.push({
      imgIdx: seg.imgIdx,
      img: seg.img,
      w: outW,
      scaledH,
      cropTopPx,
      sliceOffsetInVis: 0,
      takeH: visH,
      destY: y
    });
    y += visH;
  }
  // Guarantee strict upper bound after rounding
  const finalH = Math.min(y, MAX_EXPORT_HEIGHT);
  return {
    outW,
    totalH: finalH,
    totalMP: (outW * finalH) / 1000000,
    scaled,
    scaleFactor: factor,
    slices: [{ h: finalH, items }],
    parts: 1
  };
}

// --- Redaction Drawing ---
const scratchCanvas = document.createElement('canvas');
const scratchCtx = scratchCanvas.getContext('2d');

function applyMaskRect(targetCtx, imgCanvas, destX, destY, destW, destH, srcRect, prefs, canvasWidth) {
  if (destW <= 0.5 || destH <= 0.5) return;
  if (prefs.maskStyle === 'solid') {
    targetCtx.fillStyle = prefs.solidColor;
    targetCtx.fillRect(destX, destY, destW, destH);
    return;
  }
  // True irreversible pixel mosaic scaled proportionally to target canvas width
  // so 1080px / 1440px exports match the 640px preview granularity identically.
  const refWidth = canvasWidth || 640;
  const block = Math.max(4, Math.round(prefs.mosaicSize * (refWidth / 640)));
  const sw = Math.max(1, Math.round(destW / block));
  const sh = Math.max(1, Math.round(destH / block));
  if (scratchCanvas.width !== sw) scratchCanvas.width = sw;
  if (scratchCanvas.height !== sh) scratchCanvas.height = sh;
  scratchCtx.imageSmoothingEnabled = true;
  scratchCtx.drawImage(
    imgCanvas,
    srcRect.x, srcRect.y, Math.max(1, srcRect.w), Math.max(1, srcRect.h),
    0, 0, sw, sh
  );
  const prevSmooth = targetCtx.imageSmoothingEnabled;
  targetCtx.imageSmoothingEnabled = false;
  targetCtx.drawImage(scratchCanvas, 0, 0, sw, sh, destX, destY, destW, destH);
  targetCtx.imageSmoothingEnabled = prevSmooth;
}

function drawRedactedSlice(targetCtx, item, prefs, drawSelection, selectedBox, draftBox) {
  const { img, w, scaledH, cropTopPx, sliceOffsetInVis, takeH, destY } = item;
  const fullToSrcX = img.w / w;
  const fullToSrcY = img.h / scaledH;
  const visTop = cropTopPx + sliceOffsetInVis;
  const visBot = visTop + takeH;

  // Draw base image slice
  targetCtx.save();
  targetCtx.beginPath();
  targetCtx.rect(0, destY, w, takeH);
  targetCtx.clip();

  targetCtx.drawImage(
    img.canvas,
    0, visTop * fullToSrcY, img.w, takeH * fullToSrcY,
    0, destY, w, takeH
  );

  // Build list of redaction rects in full scaled image coords: { x, y, w, h }
  const rects = [];
  if (prefs.avatarPct > 0) {
    rects.push({
      x: 0,
      y: 0,
      w: w * (prefs.avatarPct / 100),
      h: scaledH,
      isManual: false
    });
  }
  if (prefs.headerPct > 0 && (prefs.headerAll || item.imgIdx === 0)) {
    rects.push({
      x: 0,
      y: 0,
      w: w,
      h: scaledH * (prefs.headerPct / 100),
      isManual: false
    });
  }
  img.boxes.forEach((b, boxIdx) => {
    rects.push({
      x: b.x * w,
      y: b.y * scaledH,
      w: b.w * w,
      h: b.h * scaledH,
      isManual: true,
      boxIdx
    });
  });

  for (const r of rects) {
    const ry0 = Math.max(visTop, r.y);
    const ry1 = Math.min(visBot, r.y + r.h);
    if (ry1 <= ry0) continue;
    // Outward rounding avoids a partially transparent row at a scaled edge.
    const dx = Math.floor(r.x);
    const dy = destY + Math.floor(ry0) - visTop;
    const dw = Math.ceil(r.x + r.w) - dx;
    const dh = Math.ceil(ry1) - Math.floor(ry0);
    const srcRect = {
      x: r.x * fullToSrcX,
      y: ry0 * fullToSrcY,
      w: r.w * fullToSrcX,
      h: (ry1 - ry0) * fullToSrcY
    };
    applyMaskRect(targetCtx, img.canvas, dx, dy, dw, dh, srcRect, prefs, w);

    if (drawSelection && r.isManual && selectedBox &&
        img.boxes[r.boxIdx].id === selectedBox.id) {
      targetCtx.strokeStyle = '#9e3d33';
      targetCtx.lineWidth = Math.max(2, w / 280);
      targetCtx.setLineDash([]);
      targetCtx.strokeRect(dx + 1, dy + 1, Math.max(0, dw - 2), Math.max(0, dh - 2));
    }
  }

  // Active drag draft preview
  if (drawSelection && draftBox && draftBox.imgIdx === item.imgIdx) {
    const dx = draftBox.x * w;
    const dy = destY + (draftBox.y * scaledH - visTop);
    const dw = draftBox.w * w;
    const dh = draftBox.h * scaledH;
    targetCtx.fillStyle = 'rgba(47, 82, 67, 0.22)';
    targetCtx.fillRect(dx, dy, dw, dh);
    targetCtx.strokeStyle = '#2f5243';
    targetCtx.lineWidth = Math.max(2, w / 300);
    targetCtx.setLineDash([6, 4]);
    targetCtx.strokeRect(dx, dy, dw, dh);
    targetCtx.setLineDash([]);
  }

  targetCtx.restore();
}

// --- Preview Rendering ---
let rafPending = false;
function schedulePreview() {
  if (rafPending) return;
  rafPending = true;
  requestAnimationFrame(() => {
    rafPending = false;
    renderPreview();
  });
}

function renderPreview() {
  if (!state.images.length) {
    canvas.width = 1;
    canvas.height = 1;
    state.layout = [];
    return;
  }

  // Keep preview canvas compact & crisp (max 680px wide, safe height)
  const previewW = 640;
  const rawLayout = state.images.map((img, idx) => {
    const scale = previewW / img.w;
    const scaledH = Math.max(1, Math.round(img.h * scale));
    const cropTopPx = Math.round(scaledH * (img.cropTop / 100));
    const cropBottomPx = Math.round(scaledH * (img.cropBottom / 100));
    const visH = Math.max(20, scaledH - cropTopPx - cropBottomPx);
    return { imgIdx: idx, img, w: previewW, scaledH, cropTopPx, cropBottomPx, takeH: visH, sliceOffsetInVis: 0, destY: 0 };
  });
  let totalH = rawLayout.reduce((s, r) => s + r.takeH, 0);
  // Protect preview canvas on extreme tall strips too
  const pFactor = totalH > 9000 ? 9000 / totalH : (previewW * totalH > 6000000 ? Math.sqrt(6000000 / (previewW * totalH)) : 1);
  const w = Math.max(240, Math.round(previewW * pFactor));

  let y = 0;
  state.layout = rawLayout.map(seg => {
    const scaledH = Math.max(1, Math.round(seg.img.h * (w / seg.img.w)));
    const cropTopPx = Math.round(scaledH * (seg.img.cropTop / 100));
    const cropBottomPx = Math.round(scaledH * (seg.img.cropBottom / 100));
    const takeH = Math.max(16, scaledH - cropTopPx - cropBottomPx);
    const entry = {
      imgIdx: seg.imgIdx,
      img: seg.img,
      w,
      scaledH,
      cropTopPx,
      cropBottomPx,
      sliceOffsetInVis: 0,
      takeH,
      destY: y
    };
    y += takeH;
    return entry;
  });

  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== y) canvas.height = y;
  state.previewScale = w;

  ctx.clearRect(0, 0, w, y);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, y);

  for (const item of state.layout) {
    drawRedactedSlice(ctx, item, state.prefs, true, state.selectedBox, state.draftBoxes[item.imgIdx]);
  }

  // Draw optional preview-only seam guide lines (never exported!)
  if (state.prefs.showGuides && state.layout.length > 1) {
    ctx.save();
    for (let i = 1; i < state.layout.length; i++) {
      const seamY = state.layout[i].destY;
      ctx.strokeStyle = 'rgba(47, 82, 67, 0.85)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(0, seamY);
      ctx.lineTo(w, seamY);
      ctx.stroke();

      // Subtle badge pill on the right edge
      ctx.setLineDash([]);
      const label = i + ' | ' + (i + 1);
      ctx.font = '600 12px system-ui, sans-serif';
      const tw = ctx.measureText(label).width + 14;
      const bx = w - tw - 8;
      const by = seamY - 10;
      ctx.fillStyle = 'rgba(47, 82, 67, 0.9)';
      ctx.beginPath();
      ctx.roundRect(bx, by, tw, 20, 10);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + tw / 2, by + 10.5);
    }
    ctx.restore();
  }
}

// --- Pointer Drawing & Mask Hit Testing ---
function canvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  const sx = canvas.width / Math.max(1, rect.width);
  const sy = canvas.height / Math.max(1, rect.height);
  return {
    x: Math.max(0, Math.min(canvas.width, (ev.clientX - rect.left) * sx)),
    y: Math.max(0, Math.min(canvas.height, (ev.clientY - rect.top) * sy))
  };
}

function locateSlice(py) {
  for (const seg of state.layout) {
    if (py >= seg.destY && py <= seg.destY + seg.takeH) return seg;
  }
  return state.layout[state.layout.length - 1] || null;
}

function hitTestBox(px, py) {
  const seg = locateSlice(py);
  if (!seg) return null;
  const boxes = seg.img.boxes;
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i];
    const x0 = b.x * seg.w;
    const x1 = (b.x + b.w) * seg.w;
    const y0 = seg.destY + (b.y * seg.scaledH - seg.cropTopPx);
    const y1 = y0 + b.h * seg.scaledH;
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
      return { id: b.id };
    }
  }
  return null;
}

let dragStart = null;
canvas.addEventListener('pointerdown', ev => {
  if (!state.images.length || dragStart || ev.button !== 0) return;
  const pt = canvasPoint(ev);
  const hit = hitTestBox(pt.x, pt.y);

  if (state.toolMode === 'scroll') {
    if (hit) {
      state.selectedBox = hit;
      updateBoxBar();
      schedulePreview();
    } else if (state.selectedBox) {
      state.selectedBox = null;
      updateBoxBar();
      schedulePreview();
    }
    return;
  }

  // Draw mode
  const seg = locateSlice(pt.y);
  if (!seg) return;
  dragStart = {
    pointerId: ev.pointerId,
    startX: pt.x,
    startY: pt.y,
    hit,
    moved: false
  };
  try { canvas.setPointerCapture(ev.pointerId); } catch {}
});

// Keep the drag in preview coordinates until intersecting it with each visible
// image. Normalise against the uncropped source so masks follow later edits.
function maskFragments(layout, start, end) {
  const x = Math.min(start.startX, end.x);
  const w = Math.abs(start.startX - end.x);
  const top = Math.min(start.startY, end.y);
  const bottom = Math.max(start.startY, end.y);
  return layout.map(seg => {
    const a = Math.max(0, top - seg.destY);
    const b = Math.min(seg.takeH, bottom - seg.destY);
    if (b <= a || !w) return null;
    // Crops round independently at preview and export resolutions. At a seam,
    // cover the fractional crop boundary as well as the rounded preview edge.
    let y = (seg.cropTopPx + a) / seg.scaledH;
    let yEnd = (seg.cropTopPx + b) / seg.scaledH;
    if (a === 0) y = Math.min(y, seg.img.cropTop / 100);
    if (b === seg.takeH) yEnd = Math.max(yEnd, 1 - seg.img.cropBottom / 100);
    return { imgIdx: seg.imgIdx, x: x / seg.w, w: w / seg.w, y, h: yEnd - y };
  });
}

function updateDrag(ev) {
  const pt = canvasPoint(ev);
  const dx = Math.abs(pt.x - dragStart.startX);
  const dy = Math.abs(pt.y - dragStart.startY);
  if (dx > 5 || dy > 5) dragStart.moved = true;
  if (dragStart.moved) state.draftBoxes = maskFragments(state.layout, dragStart, pt);
}

canvas.addEventListener('pointermove', ev => {
  if (dragStart?.pointerId !== ev.pointerId) return;
  updateDrag(ev);
  schedulePreview();
});

function finishDrag(ev) {
  if (dragStart?.pointerId !== ev.pointerId) return;
  const info = dragStart;
  if (ev.type === 'pointerup') updateDrag(ev);
  const parts = state.draftBoxes.filter(Boolean);
  dragStart = null;
  state.draftBoxes = [];
  if (canvas.hasPointerCapture(ev.pointerId)) canvas.releasePointerCapture(ev.pointerId);
  if (ev.type === 'pointerup') {
    if (!info.moved) state.selectedBox = info.hit;
    else if (parts.length) {
      pushUndo();
      const id = nextMaskId++;
      for (const { imgIdx, ...rect } of parts) state.images[imgIdx].boxes.push({ id, ...rect });
      state.selectedBox = { id };
    }
  }
  updateBoxBar();
  updateBoxSummary();
  schedulePreview();
}

canvas.addEventListener('pointerup', finishDrag);
canvas.addEventListener('pointercancel', finishDrag);
canvas.addEventListener('lostpointercapture', finishDrag);

function maskIds() {
  return [...new Set(state.images.flatMap(img => img.boxes.map(b => b.id)))];
}

// --- UI Sync & Rendering ---
function updateHint() {
  el('canvasHint').textContent = state.toolMode === 'draw' ? t('hintDraw') : t('hintScroll');
}

function updateBoxBar() {
  const bar = el('boxActionBar');
  const index = maskIds().indexOf(state.selectedBox?.id);
  if (index === -1) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  el('boxActionLabel').textContent = t('boxSelected', { i: index + 1 });
}

function updateBoxSummary() {
  const total = maskIds().length;
  el('boxCountVal').textContent = String(total);
  el('clearBoxesBtn').disabled = total === 0;
}

function updateExportMeta() {
  const plan = computeExportPlan();
  if (!state.images.length) {
    el('exportDim').textContent = '—';
    el('exportSafety').textContent = '';
    el('exportBtn').disabled = true;
    el('copyImgBtn').disabled = true;
    return;
  }
  el('exportBtn').disabled = false;
  el('copyImgBtn').disabled = plan.parts > 1;

  const badge = el('exportSafety');
  badge.classList.remove('is-scaled');

  if (state.prefs.exportMode === 'split' && plan.parts > 1) {
    el('exportDim').textContent = plan.outW + ' × ' + plan.totalH.toLocaleString() + ' px · ' + plan.totalMP.toFixed(1) + ' MP';
    badge.textContent = t('splitTag', { n: plan.parts });
    badge.classList.add('is-scaled');
  } else if (plan.scaled) {
    el('exportDim').textContent = plan.outW + ' × ' + plan.totalH.toLocaleString() + ' px · ' + plan.totalMP.toFixed(1) + ' MP';
    badge.textContent = t('scaledTag');
    badge.classList.add('is-scaled');
  } else {
    el('exportDim').textContent = plan.outW + ' × ' + plan.totalH.toLocaleString() + ' px · ' + plan.totalMP.toFixed(1) + ' MP';
    badge.textContent = t('safeTag');
  }
}

function syncControlsFromState() {
  const p = state.prefs;
  el('styleMosaic').classList.toggle('is-active', p.maskStyle === 'mosaic');
  el('styleMosaic').setAttribute('aria-pressed', String(p.maskStyle === 'mosaic'));
  el('styleSolid').classList.toggle('is-active', p.maskStyle === 'solid');
  el('styleSolid').setAttribute('aria-pressed', String(p.maskStyle === 'solid'));
  el('mosaicRow').hidden = p.maskStyle !== 'mosaic';
  el('colorRow').hidden = p.maskStyle !== 'solid';

  el('maskSizeRange').value = String(p.mosaicSize);
  el('maskSizeVal').textContent = p.mosaicSize + ' px';

  for (const id of ['colorSlate', 'colorInk', 'colorPaper', 'colorPine']) {
    const btn = el(id);
    btn.classList.toggle('is-active', btn.dataset.color === p.solidColor);
  }

  el('avatarRange').value = String(p.avatarPct);
  el('avatarVal').textContent = p.avatarPct.toFixed(p.avatarPct % 1 === 0 ? 0 : 1) + '%';

  el('headerRange').value = String(p.headerPct);
  el('headerVal').textContent = p.headerPct.toFixed(p.headerPct % 1 === 0 ? 0 : 1) + '%';

  el('headerAllChk').checked = p.headerAll;
  el('showGuidesChk').checked = p.showGuides;

  for (const [id, w] of [['width720', 720], ['width1080', 1080], ['width1440', 1440]]) {
    const btn = el(id);
    btn.classList.toggle('is-active', p.maxWidth === w);
    btn.setAttribute('aria-pressed', String(p.maxWidth === w));
  }
  el('outSingle').classList.toggle('is-active', p.exportMode === 'single');
  el('outSingle').setAttribute('aria-pressed', String(p.exportMode === 'single'));
  el('outSplit').classList.toggle('is-active', p.exportMode === 'split');
  el('outSplit').setAttribute('aria-pressed', String(p.exportMode === 'split'));

  const advMeta = el('exportAdvancedMeta');
  if (advMeta) {
    const modeLabel = p.exportMode === 'split' ? t('outSplit') : t('outSingle');
    advMeta.textContent = p.maxWidth + 'px · ' + modeLabel;
  }

  el('modeScroll').classList.toggle('is-active', state.toolMode === 'scroll');
  el('modeScroll').setAttribute('aria-pressed', String(state.toolMode === 'scroll'));
  el('modeDraw').classList.toggle('is-active', state.toolMode === 'draw');
  el('modeDraw').setAttribute('aria-pressed', String(state.toolMode === 'draw'));
  canvas.classList.toggle('is-drawing', state.toolMode === 'draw');
  el('addMoreBtn').disabled = state.images.length >= MAX_IMAGES;
  el('undoBtn').disabled = state.undoStack.length === 0;
  updateHint();
  updateBoxSummary();
  updateBoxBar();
}

function makeCropControl(labelText, imgIdx, field, onUpdate) {
  const img = state.images[imgIdx];
  const row = document.createElement('div');
  row.className = 'crop-row';

  const head = document.createElement('div');
  head.className = 'crop-row-head';
  const lbl = document.createElement('span');
  lbl.textContent = labelText;

  const nudges = document.createElement('span');
  nudges.className = 'nudge-group';
  const valOut = document.createElement('output');
  valOut.className = 'tabular';
  valOut.dir = 'ltr';
  const formatPct = v => v.toFixed(1) + '%';
  valOut.textContent = formatPct(img[field]);

  const minus = document.createElement('button');
  minus.type = 'button';
  minus.className = 'nudge-btn';
  minus.textContent = '−';
  minus.setAttribute('aria-label', labelText + ' -0.5%');

  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'nudge-btn';
  plus.textContent = '+';
  plus.setAttribute('aria-label', labelText + ' +0.5%');

  const slider = document.createElement('input');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '45';
  slider.step = '0.5';
  slider.value = String(img[field]);
  slider.setAttribute('aria-label', labelText);

  function applyVal(next) {
    const other = field === 'cropTop' ? img.cropBottom : img.cropTop;
    const clamped = Math.round(clamp(next, 0, Math.min(45, 85 - other), img[field]) * 2) / 2;
    img[field] = clamped;
    slider.value = String(clamped);
    valOut.textContent = formatPct(clamped);
    onUpdate();
  }

  let pushed = false;
  slider.addEventListener('pointerdown', () => { pushed = false; });
  slider.addEventListener('input', () => {
    if (!pushed) { pushUndo(); pushed = true; }
    applyVal(slider.value);
  });
  minus.onclick = () => { pushUndo(); applyVal(img[field] - 0.5); };
  plus.onclick = () => { pushUndo(); applyVal(img[field] + 0.5); };

  nudges.append(valOut, minus, plus);
  head.append(lbl, nudges);
  row.append(head, slider);
  return row;
}

function renderLists() {
  const flow = el('seamFlow');
  flow.replaceChildren();
  if (!state.images.length) return;

  const isMulti = state.images.length > 1;
  el('showGuidesRow').hidden = !isMulti;
  el('seamNote').hidden = !isMulti;

  const refresh = () => { schedulePreview(); updateExportMeta(); };

  state.images.forEach((img, idx) => {
    const card = document.createElement('div');
    card.className = 'img-card';

    const head = document.createElement('div');
    head.className = 'img-card-head';

    const meta = document.createElement('div');
    meta.className = 'img-item-meta';
    const thumb = document.createElement('img');
    thumb.className = 'img-thumb';
    thumb.alt = '';
    thumb.setAttribute('src', img.thumbUrl);
    const textWrap = document.createElement('div');
    textWrap.style.minWidth = '0';
    const name = document.createElement('div');
    name.className = 'img-name';
    name.textContent = (idx + 1) + '. ' + img.name;
    const dims = document.createElement('div');
    dims.className = 'img-dims tabular';
    dims.dir = 'ltr';
    dims.textContent = img.w + '×' + img.h;
    textWrap.append(name, dims);
    meta.append(thumb, textWrap);

    const actions = document.createElement('div');
    actions.className = 'img-item-actions';

    if (isMulti) {
      const up = document.createElement('button');
      up.type = 'button';
      up.className = 'mini-btn';
      up.textContent = '↑';
      up.disabled = idx === 0;
      up.setAttribute('aria-label', t('moveUp') + ' #' + (idx + 1));
      up.onclick = () => {
        if (idx === 0) return;
        pushUndo();
        [state.images[idx - 1], state.images[idx]] = [state.images[idx], state.images[idx - 1]];
        state.selectedBox = null;
        renderAll();
      };

      const down = document.createElement('button');
      down.type = 'button';
      down.className = 'mini-btn';
      down.textContent = '↓';
      down.disabled = idx === state.images.length - 1;
      down.setAttribute('aria-label', t('moveDown') + ' #' + (idx + 1));
      down.onclick = () => {
        if (idx >= state.images.length - 1) return;
        pushUndo();
        [state.images[idx], state.images[idx + 1]] = [state.images[idx + 1], state.images[idx]];
        state.selectedBox = null;
        renderAll();
      };
      actions.append(up, down);
    }

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'mini-btn danger';
    del.textContent = '×';
    del.setAttribute('aria-label', t('removeImg') + ' #' + (idx + 1));
    del.onclick = () => {
      pushUndo();
      state.images.splice(idx, 1);
      state.selectedBox = null;
      renderAll();
    };

    actions.append(del);
    head.append(meta, actions);
    card.append(head);

    // Outer edge trims live inside the first / last card as compact collapsible controls
    if (idx === 0) {
      const topDet = document.createElement('details');
      topDet.className = 'edge-crop-details';
      if (img.cropTop > 0) topDet.open = true;
      const sum = document.createElement('summary');
      sum.textContent = t('singleTopLabel');
      const body = document.createElement('div');
      body.className = 'edge-crop-body';
      body.append(makeCropControl(t('cropTop'), 0, 'cropTop', refresh));
      topDet.append(sum, body);
      card.append(topDet);
    }

    if (idx === state.images.length - 1) {
      const botDet = document.createElement('details');
      botDet.className = 'edge-crop-details';
      if (img.cropBottom > 0) botDet.open = true;
      const sum = document.createElement('summary');
      sum.textContent = t('singleBottomLabel', { n: idx + 1 });
      const body = document.createElement('div');
      body.className = 'edge-crop-body';
      body.append(makeCropControl(t('cropBottom'), idx, 'cropBottom', refresh));
      botDet.append(sum, body);
      card.append(botDet);
    }

    flow.append(card);

    // Pairwise seam card directly between image idx and idx+1
    if (idx < state.images.length - 1) {
      const seam = document.createElement('details');
      seam.className = 'seam-card';
      seam.open = true;
      const sum = document.createElement('summary');
      sum.textContent = t('seamLabel', { a: idx + 1, b: idx + 2 });
      const body = document.createElement('div');
      body.className = 'seam-card-body';
      body.append(
        makeCropControl('#' + (idx + 1) + ' ' + t('cropBottom'), idx, 'cropBottom', refresh),
        makeCropControl('#' + (idx + 2) + ' ' + t('cropTop'), idx + 1, 'cropTop', refresh)
      );
      seam.append(sum, body);
      flow.append(seam);
    }
  });
}

function renderAll() {
  const has = state.images.length > 0;
  el('emptyState').hidden = has;
  el('editorLayout').hidden = !has;
  el('workspace').classList.toggle('is-empty', !has);
  syncControlsFromState();
  renderLists();
  updateExportMeta();
  schedulePreview();
}

// --- Image Loading (Safe Downscale + ObjectURL Cleanup) ---
function createThumbDataUrl(srcCanvas) {
  const tw = 68;
  const th = Math.max(1, Math.round((srcCanvas.height / srcCanvas.width) * tw));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  c.getContext('2d').drawImage(srcCanvas, 0, 0, tw, th);
  const url = c.toDataURL('image/jpeg', 0.65);
  c.width = 0;
  c.height = 0;
  return url;
}

function decodeImageFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.naturalWidth > IMPORT_MAX_WIDTH ? IMPORT_MAX_WIDTH / img.naturalWidth : 1;
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const work = document.createElement('canvas');
        work.width = w;
        work.height = h;
        const wctx = work.getContext('2d');
        wctx.fillStyle = '#ffffff';
        wctx.fillRect(0, 0, w, h);
        wctx.drawImage(img, 0, 0, w, h);
        resolve({
          id: nextImgId++,
          name: file.name || ('screenshot-' + nextImgId + '.png'),
          w,
          h,
          canvas: work,
          thumbUrl: createThumbDataUrl(work),
          cropTop: 0,
          cropBottom: 0,
          boxes: []
        });
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(Error('Image decode failed'));
    };
    img.setAttribute('src', url);
  });
}

async function ingestFiles(fileList) {
  const files = [...fileList].filter(f => f && f.type && f.type.startsWith('image/'));
  if (!files.length) return;
  const remaining = state.isSampleSession ? MAX_IMAGES : MAX_IMAGES - state.images.length;
  if (remaining <= 0) {
    showToast(t('toastLimit'));
    return;
  }
  const batch = files.slice(0, remaining);
  const clipped = files.length > remaining;
  let failed = 0;

  const added = [];
  for (const f of batch) {
    try {
      added.push(await decodeImageFile(f));
    } catch {
      failed++;
    }
  }
  if (added.length) {
    pushUndo();
    if (state.isSampleSession) {
      state.images = [];
      state.selectedBox = null;
      state.isSampleSession = false;
      state.prefs = loadPrefs();
    }
    state.images.push(...added);
    renderAll();
  }
  if (failed > 0) showToast(t('toastLoadFailed'));
  else if (clipped) showToast(t('toastLimit'));
}

// --- Built-in Synthetic Sample Generator (100% fictitious, zero external assets) ---
function drawBubble(cctx, x, y, w, h, fill, lines, textColor) {
  cctx.fillStyle = fill;
  cctx.beginPath();
  cctx.roundRect(x, y, w, h, 22);
  cctx.fill();
  cctx.fillStyle = textColor;
  cctx.font = '500 24px system-ui, -apple-system, "PingFang TC", "Noto Sans TC", sans-serif';
  cctx.textBaseline = 'top';
  lines.forEach((line, i) => {
    cctx.fillText(line, x + 22, y + 18 + i * 34);
  });
}

function drawAvatar(cctx, cx, cy, r, bg, initials) {
  cctx.fillStyle = bg;
  cctx.beginPath();
  cctx.arc(cx, cy, r, 0, Math.PI * 2);
  cctx.fill();
  cctx.fillStyle = '#ffffff';
  cctx.font = '700 24px system-ui, sans-serif';
  cctx.textAlign = 'center';
  cctx.textBaseline = 'middle';
  cctx.fillText(initials, cx, cy + 1);
  cctx.textAlign = 'start';
}

function buildSampleImage(partIndex, isZh) {
  const w = 720;
  const h = 980;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');

  // Soft chat wallpaper
  g.fillStyle = '#eef1ed';
  g.fillRect(0, 0, w, h);

  // Top header bar (simulates status bar + contact name)
  g.fillStyle = '#dde4df';
  g.fillRect(0, 0, w, 108);
  g.fillStyle = '#252b27';
  g.font = '600 20px system-ui, sans-serif';
  g.fillText('09:41', 28, 30);
  g.font = '700 28px system-ui, sans-serif';
  g.fillText(isZh ? '←  陳小名 (範例群組)' : '←  Alex Chen (Sample)', 28, 76);

  const setsZh = [
    [
      { me: false, av: '#5f7f6d', ini: 'A', lines: ['明天下午兩點見面嗎？', '記得帶上樣本資料。'] },
      { me: true, lines: ['沒問題，我整理完就出發。'] },
      { me: false, av: '#6c7c8a', ini: 'B', lines: ['地點在捷運站 3 號出口，', '找不到可以傳訊 @demo_user_01。'] },
      { me: true, lines: ['收到！到門口再叫你。'] }
    ],
    [
      { me: false, av: '#6c7c8a', ini: 'B', lines: ['地點在捷運站 3 號出口，', '找不到可以傳訊 @demo_user_01。'] },
      { me: true, lines: ['收到！到門口再叫你。'] },
      { me: false, av: '#5f7f6d', ini: 'A', lines: ['順便確認一下預算範圍，', '這個案子走簡單耐用路線。'] },
      { me: true, lines: ['好，我們現場直接對細節。'] }
    ],
    [
      { me: true, lines: ['好，我們現場直接對細節。'] },
      { me: false, av: '#857767', ini: 'C', lines: ['聯絡人王範例已同意時間，', '文件我先放進共用資料夾囉。'] },
      { me: false, av: '#5f7f6d', ini: 'A', lines: ['太好了，謝謝大家幫忙！'] },
      { me: true, lines: ['明天見。'] }
    ]
  ];
  const setsEn = [
    [
      { me: false, av: '#5f7f6d', ini: 'A', lines: ['Are we still meeting at 2 PM?', 'Bring the mockups please.'] },
      { me: true, lines: ['Yes, packing everything now.'] },
      { me: false, av: '#6c7c8a', ini: 'B', lines: ['Meet by Exit 3 at the station.', 'Ping @demo_user_01 if needed.'] },
      { me: true, lines: ['Got it! See you soon.'] }
    ],
    [
      { me: false, av: '#6c7c8a', ini: 'B', lines: ['Meet by Exit 3 at the station.', 'Ping @demo_user_01 if needed.'] },
      { me: true, lines: ['Got it! See you soon.'] },
      { me: false, av: '#5f7f6d', ini: 'A', lines: ['Quick check on the layout:', 'keep it calm and uncluttered.'] },
      { me: true, lines: ['Agreed, let us review in person.'] }
    ],
    [
      { me: true, lines: ['Agreed, let us review in person.'] },
      { me: false, av: '#857767', ini: 'C', lines: ['Jordan Sample confirmed the slot.', 'Draft notes are in the folder.'] },
      { me: false, av: '#5f7f6d', ini: 'A', lines: ['Awesome, thanks everyone!'] },
      { me: true, lines: ['See you tomorrow.'] }
    ]
  ];

  const rows = (isZh ? setsZh : setsEn)[partIndex];
  let y = 148;
  for (const row of rows) {
    const bh = row.lines.length * 34 + 34;
    const bw = 468;
    if (row.me) {
      drawBubble(g, w - bw - 28, y, bw, bh, '#2f5243', row.lines, '#ffffff');
    } else {
      drawAvatar(g, 60, y + 34, 34, row.av, row.ini);
      drawBubble(g, 114, y, bw, bh, '#ffffff', row.lines, '#252b27');
    }
    y += bh + 52;
  }

  // Bottom chat input bar (to show seam trimming)
  g.fillStyle = '#e5e7e3';
  g.fillRect(0, h - 94, w, 94);
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.roundRect(24, h - 72, w - 120, 48, 24);
  g.fill();
  g.fillStyle = '#7b847e';
  g.font = '500 22px system-ui, sans-serif';
  g.fillText(isZh ? '輸入訊息…' : 'Message…', 48, h - 41);

  return {
    id: nextImgId++,
    name: 'sample-' + (partIndex + 1) + '.png',
    w,
    h,
    canvas: c,
    thumbUrl: createThumbDataUrl(c),
    cropTop: partIndex > 0 ? 11.5 : 0,
    cropBottom: partIndex < 2 ? 10.5 : 0,
    boxes: []
  };
}

function loadSampleChat() {
  const isZh = currentLang().startsWith('zh');
  pushUndo();
  state.isSampleSession = true;
  state.images = [
    buildSampleImage(0, isZh),
    buildSampleImage(1, isZh),
    buildSampleImage(2, isZh)
  ];
  state.prefs.avatarPct = 15.5;
  state.prefs.headerPct = 11;
  state.prefs.headerAll = true;
  state.prefs.maskStyle = 'mosaic';
  state.selectedBox = null;
  renderAll();
  showToast(t('toastSampleLoaded'));
}

// --- Export Engine (100% local PNG, auto-release temporary canvas memory) ---
function renderSliceToBlob(slice, outW) {
  return new Promise((resolve, reject) => {
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = Math.max(1, slice.h);
    const octx = out.getContext('2d');
    if (!octx) {
      out.width = 0;
      out.height = 0;
      reject(Error('Canvas unavailable'));
      return;
    }
    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, out.width, out.height);
    for (const item of slice.items) {
      drawRedactedSlice(octx, item, state.prefs, false, null, null);
    }
    out.toBlob(blob => {
      out.width = 0;
      out.height = 0;
      if (blob) resolve(blob);
      else reject(Error('PNG export returned empty blob'));
    }, 'image/png');
  });
}

function timestampSlug() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.download = filename;
  a.rel = 'noopener';
  a.setAttribute('href', url);
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

async function exportPng() {
  if (!state.images.length) return;
  const plan = computeExportPlan();
  const btn = el('exportBtn');
  btn.disabled = true;
  try {
    const stamp = timestampSlug();
    for (let i = 0; i < plan.slices.length; i++) {
      if (i > 0) await new Promise(r => setTimeout(r, 220));
      const blob = await renderSliceToBlob(plan.slices[i], plan.outW);
      const name = plan.slices.length === 1
        ? 'chat-blur-' + stamp + '.png'
        : 'chat-blur-' + stamp + '-part' + (i + 1) + '.png';
      triggerBlobDownload(blob, name);
    }
    showToast(plan.slices.length === 1 ? t('toastExported') : t('toastExportParts', { n: plan.slices.length }));
  } catch {
    showToast(t('unexpectedError'));
  } finally {
    btn.disabled = state.images.length === 0;
  }
}

async function copyImage() {
  if (!state.images.length) return;
  const plan = computeExportPlan();
  if (plan.parts > 1 || typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    showToast(t('toastCopyUnsupported'));
    return;
  }
  try {
    const blob = await renderSliceToBlob(plan.slices[0], plan.outW);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    showToast(t('toastCopied'));
  } catch {
    showToast(t('toastCopyUnsupported'));
  }
}

// --- Share Tool (R053: inside Help dialog) ---
async function shareTool() {
  const shareData = { title: t('appTitle'), url: PUBLIC_URL };
  if (navigator.share) {
    try {
      await navigator.share(shareData);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(PUBLIC_URL);
    showToast(t('toastShared'));
  } catch {
    const field = document.createElement('textarea');
    field.readOnly = true;
    field.value = PUBLIC_URL;
    field.dir = 'ltr';
    field.setAttribute('aria-label', t('shareTool'));
    dialog.querySelector('.share-box').append(field);
    field.select();
    try {
      if (document.execCommand('copy')) {
        field.remove();
        showToast(t('toastShared'));
        return;
      }
    } catch {}
    field.addEventListener('blur', () => field.remove(), { once: true });
  }
}

// --- Event Wiring ---
el('help').onclick = () => dialog.showModal();
el('shareBtn').onclick = shareTool;
el('pickBtn').onclick = () => fileInput.click();
el('addMoreBtn').onclick = () => fileInput.click();
el('sampleBtn').onclick = loadSampleChat;
el('undoBtn').onclick = undo;
el('exportBtn').onclick = exportPng;
el('copyImgBtn').onclick = copyImage;

fileInput.onchange = async () => {
  if (fileInput.files?.length) await ingestFiles(fileInput.files);
  fileInput.value = '';
};

// Drag-and-drop import on both empty state and active editor
const dropZone = el('dropZone');
dropZone.addEventListener('dragover', ev => {
  ev.preventDefault();
  dropZone.classList.add('is-dragover');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('is-dragover'));
dropZone.addEventListener('drop', async ev => {
  ev.preventDefault();
  dropZone.classList.remove('is-dragover');
  if (ev.dataTransfer?.files?.length) await ingestFiles(ev.dataTransfer.files);
});

const editorLayout = el('editorLayout');
editorLayout.addEventListener('dragover', ev => {
  if (!ev.dataTransfer?.types?.includes('Files')) return;
  ev.preventDefault();
  editorLayout.classList.add('is-dragover');
});
editorLayout.addEventListener('dragleave', ev => {
  if (ev.relatedTarget && editorLayout.contains(ev.relatedTarget)) return;
  editorLayout.classList.remove('is-dragover');
});
editorLayout.addEventListener('drop', async ev => {
  editorLayout.classList.remove('is-dragover');
  if (!ev.dataTransfer?.files?.length) return;
  ev.preventDefault();
  await ingestFiles(ev.dataTransfer.files);
});

// Clipboard paste import (Ctrl+V / Cmd+V)
document.addEventListener('paste', async ev => {
  if (document.querySelector('dialog[open]') || ev.target.isContentEditable || ev.target.matches?.('input, textarea')) return;
  const cd = ev.clipboardData;
  if (!cd) return;
  const files = [];
  if (cd.items) {
    for (const item of cd.items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
  }
  if (!files.length && cd.files?.length) {
    for (const f of cd.files) {
      if (f.type && f.type.startsWith('image/')) files.push(f);
    }
  }
  if (files.length) {
    ev.preventDefault();
    await ingestFiles(files);
  }
});

// Interaction mode toggle
el('modeScroll').onclick = () => {
  state.toolMode = 'scroll';
  syncControlsFromState();
};
el('modeDraw').onclick = () => {
  state.toolMode = 'draw';
  syncControlsFromState();
};

// Delete selected box
el('deleteBoxBtn').onclick = () => {
  const sel = state.selectedBox;
  if (!sel || !maskIds().includes(sel.id)) return;
  pushUndo();
  for (const img of state.images) img.boxes = img.boxes.filter(box => box.id !== sel.id);
  state.selectedBox = null;
  updateBoxBar();
  updateBoxSummary();
  schedulePreview();
};

el('clearBoxesBtn').onclick = () => {
  if (!state.images.some(img => img.boxes.length > 0)) return;
  pushUndo();
  for (const img of state.images) img.boxes = [];
  state.selectedBox = null;
  updateBoxBar();
  updateBoxSummary();
  schedulePreview();
};

// Mask style & options (all wired to Undo)
function bindSliderUndo(sliderEl, onInput) {
  let pushed = false;
  sliderEl.addEventListener('pointerdown', () => { pushed = false; });
  sliderEl.addEventListener('keydown', () => { pushed = false; });
  sliderEl.addEventListener('input', () => {
    if (!pushed) { pushUndo(); pushed = true; }
    onInput();
  });
}

el('styleMosaic').onclick = () => {
  if (state.prefs.maskStyle === 'mosaic') return;
  pushUndo();
  state.prefs.maskStyle = 'mosaic';
  savePreference('maskStyle');
  syncControlsFromState();
  schedulePreview();
};
el('styleSolid').onclick = () => {
  if (state.prefs.maskStyle === 'solid') return;
  pushUndo();
  state.prefs.maskStyle = 'solid';
  savePreference('maskStyle');
  syncControlsFromState();
  schedulePreview();
};

bindSliderUndo(el('maskSizeRange'), () => {
  state.prefs.mosaicSize = Math.round(clamp(el('maskSizeRange').value, 6, 32, 14));
  el('maskSizeVal').textContent = state.prefs.mosaicSize + ' px';
  savePreference('mosaicSize');
  schedulePreview();
});

for (const id of ['colorSlate', 'colorInk', 'colorPaper', 'colorPine']) {
  const btn = el(id);
  btn.onclick = () => {
    if (state.prefs.solidColor === btn.dataset.color) return;
    pushUndo();
    state.prefs.solidColor = btn.dataset.color;
    savePreference('solidColor');
    syncControlsFromState();
    schedulePreview();
  };
}

bindSliderUndo(el('avatarRange'), () => {
  const v = Math.round(clamp(el('avatarRange').value, 0, 28, 0) * 2) / 2;
  state.prefs.avatarPct = v;
  el('avatarVal').textContent = v.toFixed(v % 1 === 0 ? 0 : 1) + '%';
  savePreference('avatarPct');
  schedulePreview();
});

bindSliderUndo(el('headerRange'), () => {
  const v = Math.round(clamp(el('headerRange').value, 0, 22, 0) * 2) / 2;
  state.prefs.headerPct = v;
  el('headerVal').textContent = v.toFixed(v % 1 === 0 ? 0 : 1) + '%';
  savePreference('headerPct');
  schedulePreview();
});

el('headerAllChk').onchange = () => {
  pushUndo();
  state.prefs.headerAll = el('headerAllChk').checked;
  savePreference('headerAll');
  schedulePreview();
};

el('showGuidesChk').onchange = () => {
  state.prefs.showGuides = el('showGuidesChk').checked;
  savePreference('showGuides');
  schedulePreview();
};

el('resetCropsBtn').onclick = () => {
  if (!state.images.some(img => img.cropTop > 0 || img.cropBottom > 0)) return;
  pushUndo();
  for (const img of state.images) { img.cropTop = 0; img.cropBottom = 0; }
  renderAll();
};

// Export options
for (const [id, w] of [['width720', 720], ['width1080', 1080], ['width1440', 1440]]) {
  el(id).onclick = () => {
    state.prefs.maxWidth = w;
    savePreference('maxWidth');
    syncControlsFromState();
    updateExportMeta();
  };
}
el('outSingle').onclick = () => {
  state.prefs.exportMode = 'single';
  savePreference('exportMode');
  syncControlsFromState();
  updateExportMeta();
};
el('outSplit').onclick = () => {
  state.prefs.exportMode = 'split';
  savePreference('exportMode');
  syncControlsFromState();
  updateExportMeta();
};

// Clear all workspace (keeps Undo available for accidental clicks; restores real user prefs if leaving sample)
const confirmClearDialog = el('confirmClearDialog');
function performResetAll() {
  if (!state.images.length) return;
  pushUndo();
  if (state.isSampleSession) {
    state.isSampleSession = false;
    state.prefs = loadPrefs();
  }
  state.images = [];
  state.selectedBox = null;
  state.draftBoxes = [];
  renderAll();
  showToast(t('toastReset'));
}

el('resetAllBtn').onclick = () => {
  if (!state.images.length) return;
  if (confirmClearDialog && typeof confirmClearDialog.showModal === 'function') {
    confirmClearDialog.showModal();
  } else if (confirmClearDialog) {
    confirmClearDialog.setAttribute('open', '');
  } else {
    performResetAll();
  }
};

if (confirmClearDialog) {
  el('confirmClearCancel').onclick = () => confirmClearDialog.close?.();
  el('confirmClearOk').onclick = () => {
    confirmClearDialog.close?.();
    performResetAll();
  };
  confirmClearDialog.addEventListener('click', ev => {
    if (ev.target === confirmClearDialog && typeof confirmClearDialog.close === 'function') {
      confirmClearDialog.close();
    }
  });
}

// Mobile panel tabs
const tabMap = [
  ['tabMask', 'panelMask'],
  ['tabSeam', 'panelSeam'],
  ['tabExport', 'panelExport']
];
for (const [tabId, panelId] of tabMap) {
  el(tabId).onclick = () => {
    for (const [tid, pid] of tabMap) {
      const active = tid === tabId;
      el(tid).classList.toggle('is-active', active);
      el(tid).setAttribute('aria-selected', String(active));
      el(pid).classList.toggle('is-active', active);
    }
  };
}

// Keyboard shortcuts
document.addEventListener('keydown', ev => {
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  const inField = tag === 'input' || tag === 'select' || tag === 'textarea';
  if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey && ev.key.toLowerCase() === 'z' && !inField) {
    if (state.undoStack.length) {
      ev.preventDefault();
      undo();
    }
    return;
  }
  if ((ev.key === 'Delete' || ev.key === 'Backspace') && !inField && !dialog.open && state.selectedBox) {
    ev.preventDefault();
    el('deleteBoxBtn').click();
    return;
  }
  if (ev.key === 'Escape' && !dialog.open && state.selectedBox) {
    state.selectedBox = null;
    updateBoxBar();
    schedulePreview();
    return;
  }
  if (ev.key === '?' && !inField && !dialog.open) {
    dialog.showModal();
  }
});

// Global error escape hatch
function showErrorBar() {
  el('errorBar').hidden = false;
}
window.addEventListener('error', showErrorBar);
window.addEventListener('unhandledrejection', showErrorBar);
el('recoverBtn').onclick = () => {
  try {
    localStorage.removeItem(PREF_KEY);
    for (const key of Object.keys(DEFAULT_PREFS)) localStorage.removeItem(PREF_KEY + '.' + key);
    localStorage.removeItem(LANG_KEY);
  } catch {}
  state.prefs = { ...DEFAULT_PREFS };
  state.isSampleSession = false;
  state.images = [];
  state.undoStack = [];
  state.selectedBox = null;
  state.draftBoxes = [];
  choice = null;
  el('errorBar').hidden = true;
  translate();
  renderAll();
};

// Initial render
translate();
renderAll();
