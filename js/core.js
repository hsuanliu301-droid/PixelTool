// ===== PhotoStudio Pro AI 主控核心 (core.js) =====
window.PS = {
  state: {
    width: 900,
    height: 1125,
    zoom: 0.65,
    panX: 0,
    panY: 0,
    tool: 'move',         // move | marquee | lasso | wand | crop | stamp | heal | inpaint | liquify | maskbrush | text
    liquifyMode: 'push',
    maskBrushColor: 'black',
    brushSize: 48,
    brushStrength: 65,
    stampSource: null,    // { x, y } Alt 取樣源點
    selection: null,      // { type: 'rect'|'poly', rect?, points? }
    cropRect: null,       // { x, y, w, h }
    showRulers: true,
    rulerUnit: 'px',
    layers: [],           // { id, name, canvas, maskCanvas?, visible, opacity, blend, type, x, y, scaleX, scaleY, rotation, meta }
    activeLayerId: null,
    history: [],
    historyIndex: -1,
    comparing: false,
    bgColor: 'transparent',
    landmarks: null,
    portrait: { smooth: 0, texture: 75, whiten: 0, darkCircle: 0, slimFace: 0, bigEyes: 0, slimNose: 0, smile: 0, slimWaist: 0, longLegs: 0, bokeh: 0 },
    makeup: { foundation: 0, brow: 0, browStyle: 'wild', eyeshadow: 0, eyeliner: 0, lens: 0, lensColor: '#6b4423', blush: 0, blushStyle: 'apple', contour: 0, lipstick: 0, lipColor: '#d96b6b', lipFinish: 'glossy' },
    filter: { name: 'none', intensity: 80 },
    adj: { exposure: 0, contrast: 0, saturation: 0, temp: 0, sharpen: 0 },
    curves: {
      active: 'rgb',
      rgb: [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      r:   [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      g:   [{ x: 0, y: 0 }, { x: 255, y: 255 }],
      b:   [{ x: 0, y: 0 }, { x: 255, y: 255 }]
    }
  },

  dom: {},
  modules: {},

  init() {
    if (window.lucide) lucide.createIcons();
    this.dom = {
      mainCanvas: document.getElementById('mainCanvas'),
      ctx: document.getElementById('mainCanvas').getContext('2d', { willReadFrequently: true }),
      overlayCanvas: document.getElementById('overlayCanvas'),
      octx: document.getElementById('overlayCanvas').getContext('2d'),
      wrapper: document.getElementById('canvasWrapper'),
      container: document.getElementById('canvasContainer'),
      rulerTop: document.getElementById('rulerTop'),
      rulerLeft: document.getElementById('rulerLeft'),
      canvasShell: document.getElementById('canvasShell')
    };

    Object.values(this.modules).forEach(mod => {
      if (typeof mod.init === 'function') mod.init(this);
    });

    this.createInitialSample();
    this.fitCanvasToScreen();
    this.saveHistory();
    this.renderAll();
    this.bindCoreUI();
    window.addEventListener('resize', () => this.drawRulers());
  },

  createInitialSample() {
    const s = this.state;
    this.dom.mainCanvas.width = this.dom.overlayCanvas.width = s.width;
    this.dom.mainCanvas.height = this.dom.overlayCanvas.height = s.height;

    const c = document.createElement('canvas');
    c.width = s.width; c.height = s.height;
    const g = c.getContext('2d');
    const grad = g.createLinearGradient(0, 0, c.width, c.height);
    grad.addColorStop(0, '#cfd8dc'); grad.addColorStop(1, '#90a4ae');
    g.fillStyle = grad; g.fillRect(0, 0, c.width, c.height);

    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.font = 'bold 28px "Noto Sans TC", sans-serif';
    g.textAlign = 'center';
    g.fillText('點擊上方「開啟原圖」或按 Ctrl+V 貼上相片', c.width / 2, c.height / 2 - 14);
    g.font = '18px "Noto Sans TC", sans-serif';
    g.fillText('支援多圖層、調色曲線、仿製印章 (S) 與 AI 五官精修', c.width / 2, c.height / 2 + 24);

    if (this.modules.layersText) {
      this.modules.layersText.addLayer('背景底圖', c, 'image');
    }
    if (this.modules.faceAi) {
      s.landmarks = this.modules.faceAi.getDefaultLandmarks();
    }
  },

  getActiveLayer() {
    return this.state.layers.find(l => l.id === this.state.activeLayerId) || this.state.layers[0];
  },

  // ===== 歷史紀錄快照 (含圖層與遮罩) =====
  saveHistory() {
    const s = this.state;
    const snapLayers = s.layers.map(l => {
      let cCopy = null, mCopy = null;
      if (l.canvas) {
        cCopy = document.createElement('canvas');
        cCopy.width = l.canvas.width; cCopy.height = l.canvas.height;
        cCopy.getContext('2d').drawImage(l.canvas, 0, 0);
      }
      if (l.maskCanvas) {
        mCopy = document.createElement('canvas');
        mCopy.width = l.maskCanvas.width; mCopy.height = l.maskCanvas.height;
        mCopy.getContext('2d').drawImage(l.maskCanvas, 0, 0);
      }
      return { ...l, canvas: cCopy, maskCanvas: mCopy, meta: JSON.parse(JSON.stringify(l.meta || {})) };
    });

    s.history = s.history.slice(0, s.historyIndex + 1);
    s.history.push({ width: s.width, height: s.height, layers: snapLayers, activeLayerId: s.activeLayerId });
    if (s.history.length > 20) s.history.shift();
    s.historyIndex = s.history.length - 1;
    this.updateHistoryButtons();
  },

  undo() {
    const s = this.state;
    if (s.historyIndex <= 0) return;
    s.historyIndex--;
    this.restoreHistoryItem(s.history[s.historyIndex]);
  },

  redo() {
    const s = this.state;
    if (s.historyIndex >= s.history.length - 1) return;
    s.historyIndex++;
    this.restoreHistoryItem(s.history[s.historyIndex]);
  },

  restoreHistoryItem(item) {
    const s = this.state;
    s.width = item.width; s.height = item.height;
    this.dom.mainCanvas.width = this.dom.overlayCanvas.width = s.width;
    this.dom.mainCanvas.height = this.dom.overlayCanvas.height = s.height;
    s.layers = item.layers.map(l => {
      let cCopy = null, mCopy = null;
      if (l.canvas) {
        cCopy = document.createElement('canvas');
        cCopy.width = l.canvas.width; cCopy.height = l.canvas.height;
        cCopy.getContext('2d').drawImage(l.canvas, 0, 0);
      }
      if (l.maskCanvas) {
        mCopy = document.createElement('canvas');
        mCopy.width = l.maskCanvas.width; mCopy.height = l.maskCanvas.height;
        mCopy.getContext('2d').drawImage(l.maskCanvas, 0, 0);
      }
      return { ...l, canvas: cCopy, maskCanvas: mCopy, meta: JSON.parse(JSON.stringify(l.meta || {})) };
    });
    s.activeLayerId = item.activeLayerId;
    this.updateHistoryButtons();
    if (this.modules.layersText) this.modules.layersText.updateLayerPanel();
    this.renderAll();
  },

  updateHistoryButtons() {
    const s = this.state;
    document.getElementById('btnUndo').disabled = s.historyIndex <= 0;
    document.getElementById('btnRedo').disabled = s.historyIndex >= s.history.length - 1;
  },

  // ===== 總渲染管線 (圖層合成 -> 人像液化 -> 調色曲線/磨皮濾鏡 -> AI美妝 -> 互動疊加層) =====
  renderAll() {
    const s = this.state;
    const ctx = this.dom.ctx;
    ctx.clearRect(0, 0, s.width, s.height);

    if (s.bgColor !== 'transparent') {
      ctx.fillStyle = s.bgColor;
      ctx.fillRect(0, 0, s.width, s.height);
    }

    s.layers.forEach(layer => {
      if (!layer.visible) return;
      ctx.save();
      ctx.globalAlpha = layer.opacity ?? 1;
      ctx.globalCompositeOperation = layer.blend || 'source-over';

      const sx = layer.scaleX ?? 1;
      const sy = layer.scaleY ?? 1;
      const rot = ((layer.rotation || 0) * Math.PI) / 180;

      if (layer.type === 'text') {
        const fs = layer.meta.size || 64;
        const ff = layer.meta.fontFamily || "'Noto Sans TC', sans-serif";
        ctx.translate(layer.x, layer.y);
        ctx.rotate(rot);
        ctx.scale(sx, sy);
        ctx.font = `bold ${fs}px ${ff}`;
        ctx.fillStyle = layer.meta.color || '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 10;
        ctx.fillText(layer.meta.text || '', 0, 0);
      } else if (layer.canvas) {
        const lw = layer.canvas.width * sx;
        const lh = layer.canvas.height * sy;
        const cx = layer.x + lw / 2;
        const cy = layer.y + lh / 2;
        ctx.translate(cx, cy);
        ctx.rotate(rot);

        if (layer.maskCanvas) {
          // 套用黑白圖層遮罩
          const masked = document.createElement('canvas');
          masked.width = layer.canvas.width;
          masked.height = layer.canvas.height;
          const mctx = masked.getContext('2d');
          mctx.drawImage(layer.canvas, 0, 0);
          mctx.globalCompositeOperation = 'destination-in';
          mctx.drawImage(layer.maskCanvas, 0, 0);
          ctx.drawImage(masked, -lw / 2, -lh / 2, lw, lh);
        } else {
          ctx.drawImage(layer.canvas, -lw / 2, -lh / 2, lw, lh);
        }
      }
      ctx.restore();
    });

    if (!s.comparing) {
      if (this.modules.faceAi) {
        if (s.portrait.bokeh > 0) this.modules.faceAi.applyPortraitBokeh(s.portrait.bokeh / 100);
        this.modules.faceAi.applyPortraitWarp();
      }
      if (this.modules.colorFilters) {
        this.modules.colorFilters.applyPixelAdjustments();
      }
      if (this.modules.faceAi) {
        this.modules.faceAi.applyAutoMakeup();
      }
    }

    this.renderOverlays();
  },

  // ===== 繪製互動控制框 (自由變形框 Ctrl+T / 選取區 / 裁切框 / 印章取樣點 / 五官網格) =====
  renderOverlays() {
    const s = this.state;
    const octx = this.dom.octx;
    octx.clearRect(0, 0, s.width, s.height);

    // 1. 移動/自由變形框 (V)
    const active = this.getActiveLayer();
    if (s.tool === 'move' && active && active.visible) {
      const box = this.getLayerBounds(active);
      octx.save();
      octx.strokeStyle = '#38bdf8';
      octx.lineWidth = 1.5 / s.zoom;
      octx.strokeRect(box.x, box.y, box.w, box.h);

      const hs = 8 / s.zoom;
      const pts = [
        [box.x, box.y], [box.x + box.w / 2, box.y], [box.x + box.w, box.y],
        [box.x + box.w, box.y + box.h / 2], [box.x + box.w, box.y + box.h],
        [box.x + box.w / 2, box.y + box.h], [box.x, box.y + box.h], [box.x, box.y + box.h / 2]
      ];
      octx.fillStyle = '#ffffff';
      pts.forEach(([px, py]) => {
        octx.fillRect(px - hs / 2, py - hs / 2, hs, hs);
        octx.strokeRect(px - hs / 2, py - hs / 2, hs, hs);
      });
      octx.restore();
    }

    // 2. 選取框 / 套索選區 (螞蟻線)
    if (s.selection) {
      octx.save();
      octx.strokeStyle = '#ffffff';
      octx.lineWidth = 1.5 / s.zoom;
      octx.setLineDash([6 / s.zoom, 4 / s.zoom]);
      if (s.selection.type === 'rect' && s.selection.rect) {
        const r = s.selection.rect;
        octx.strokeRect(r.x, r.y, r.w, r.h);
      } else if (s.selection.type === 'poly' && s.selection.points?.length > 1) {
        octx.beginPath();
        s.selection.points.forEach((p, i) => i === 0 ? octx.moveTo(p.x, p.y) : octx.lineTo(p.x, p.y));
        octx.closePath();
        octx.stroke();
      }
      octx.restore();
    }

    // 3. 畫布裁切框 (C)
    if (s.tool === 'crop' && s.cropRect) {
      const cr = s.cropRect;
      octx.save();
      octx.fillStyle = 'rgba(0,0,0,0.55)';
      octx.fillRect(0, 0, s.width, cr.y);
      octx.fillRect(0, cr.y + cr.h, s.width, s.height - (cr.y + cr.h));
      octx.fillRect(0, cr.y, cr.x, cr.h);
      octx.fillRect(cr.x + cr.w, cr.y, s.width - (cr.x + cr.w), cr.h);

      octx.strokeStyle = '#fbbf24';
      octx.lineWidth = 2 / s.zoom;
      octx.strokeRect(cr.x, cr.y, cr.w, cr.h);
      octx.restore();
    }

    // 4. 仿製印章取樣十字準心 (S)
    if (s.tool === 'stamp' && s.stampSource) {
      const { x, y } = s.stampSource;
      const r = 10 / s.zoom;
      octx.save();
      octx.strokeStyle = '#fbbf24';
      octx.lineWidth = 2 / s.zoom;
      octx.beginPath();
      octx.arc(x, y, r, 0, Math.PI * 2);
      octx.moveTo(x - r * 1.5, y); octx.lineTo(x + r * 1.5, y);
      octx.moveTo(x, y - r * 1.5); octx.lineTo(x, y + r * 1.5);
      octx.stroke();
      octx.restore();
    }

    // 5. 五官網格顯示
    if (this.modules.faceAi) {
      this.modules.faceAi.drawOverlayLandmarks(octx);
    }
  },

  getLayerBounds(layer) {
    const sx = layer.scaleX ?? 1;
    const sy = layer.scaleY ?? 1;
    if (layer.type === 'text') {
      const fs = (layer.meta.size || 64) * sy;
      const w = Math.max(40, (layer.meta.text || '').length * fs * 0.65);
      return { x: layer.x, y: layer.y - fs * 0.85, w, h: fs * 1.1 };
    }
    return {
      x: layer.x,
      y: layer.y,
      w: (layer.canvas ? layer.canvas.width : 100) * sx,
      h: (layer.canvas ? layer.canvas.height : 100) * sy
    };
  },

  // ===== 視窗縮放與動態刻度尺標 (Ctrl + R) =====
  updateTransform() {
    const s = this.state;
    this.dom.wrapper.style.transform = `translate(${s.panX}px, ${s.panY}px) scale(${s.zoom})`;
    document.getElementById('infoZoom').textContent = `${Math.round(s.zoom * 100)}%`;
    document.getElementById('infoResolution').textContent = `${s.width} × ${s.height} px`;
    this.drawRulers();
  },

  fitCanvasToScreen() {
    const rect = this.dom.container.getBoundingClientRect();
    const s = this.state;
    s.zoom = Math.min((rect.width - 50) / s.width, (rect.height - 60) / s.height, 1);
    s.zoom = Math.max(0.1, s.zoom);
    s.panX = 0; s.panY = 0;
    this.updateTransform();
  },

  drawRulers() {
    const s = this.state;
    this.dom.canvasShell.classList.toggle('hide-rulers', !s.showRulers);
    if (!s.showRulers) return;

    const topRect = this.dom.rulerTop.getBoundingClientRect();
    const leftRect = this.dom.rulerLeft.getBoundingClientRect();
    const wrapRect = this.dom.wrapper.getBoundingClientRect();
    if (topRect.width <= 0 || leftRect.height <= 0) return;

    const dpr = window.devicePixelRatio || 1;
    this.dom.rulerTop.width = topRect.width * dpr;
    this.dom.rulerTop.height = 20 * dpr;
    this.dom.rulerLeft.width = 20 * dpr;
    this.dom.rulerLeft.height = leftRect.height * dpr;

    const originX = wrapRect.left - topRect.left;
    const originY = wrapRect.top - leftRect.top;
    const factor = s.rulerUnit === 'mm' ? (25.4 / 96) : (s.rulerUnit === 'cm' ? (2.54 / 96) : 1);
    const step = Math.max(20, Math.round(100 / s.zoom / 10) * 10);

    const ctxT = this.dom.rulerTop.getContext('2d');
    ctxT.scale(dpr, dpr);
    ctxT.fillStyle = '#222'; ctxT.fillRect(0, 0, topRect.width, 20);
    ctxT.strokeStyle = '#666'; ctxT.fillStyle = '#aaa'; ctxT.font = '9px sans-serif';
    ctxT.beginPath();
    for (let px = 0; px <= s.width + step * 4; px += step / 5) {
      const sx = originX + px * s.zoom;
      if (sx < 0 || sx > topRect.width) continue;
      const major = Math.round(px) % step === 0;
      ctxT.moveTo(sx, major ? 4 : 13); ctxT.lineTo(sx, 20);
      if (major) ctxT.fillText(Math.round(px * factor), sx + 2, 11);
    }
    ctxT.stroke();

    const ctxL = this.dom.rulerLeft.getContext('2d');
    ctxL.scale(dpr, dpr);
    ctxL.fillStyle = '#222'; ctxL.fillRect(0, 0, 20, leftRect.height);
    ctxL.strokeStyle = '#666'; ctxL.fillStyle = '#aaa'; ctxL.font = '9px sans-serif';
    ctxL.beginPath();
    for (let py = 0; py <= s.height + step * 4; py += step / 5) {
      const sy = originY + py * s.zoom;
      if (sy < 0 || sy > leftRect.height) continue;
      const major = Math.round(py) % step === 0;
      ctxL.moveTo(major ? 4 : 13, sy); ctxL.lineTo(20, sy);
      if (major) {
        ctxL.save(); ctxL.translate(10, sy + 2); ctxL.rotate(-Math.PI / 2);
        ctxL.fillText(Math.round(py * factor), 0, 0); ctxL.restore();
      }
    }
    ctxL.stroke();
  },

  bindCoreUI() {
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(c => c.classList.add('hidden'));
        btn.classList.add('active');
        document.getElementById('tab-' + btn.dataset.tab).classList.remove('hidden');
      });
    });

    document.getElementById('btnUndo').addEventListener('click', () => this.undo());
    document.getElementById('btnRedo').addEventListener('click', () => this.redo());
    document.getElementById('btnZoomIn').addEventListener('click', () => { this.state.zoom = Math.min(4, this.state.zoom * 1.15); this.updateTransform(); });
    document.getElementById('btnZoomOut').addEventListener('click', () => { this.state.zoom = Math.max(0.1, this.state.zoom * 0.85); this.updateTransform(); });
    document.getElementById('btnZoomFit').addEventListener('click', () => this.fitCanvasToScreen());

    document.getElementById('chkRulers').addEventListener('change', (e) => {
      this.state.showRulers = e.target.checked;
      this.drawRulers();
    });
    document.getElementById('rulerCorner').addEventListener('click', () => {
      const units = ['px', 'mm', 'cm'];
      this.state.rulerUnit = units[(units.indexOf(this.state.rulerUnit) + 1) % units.length];
      document.getElementById('rulerCorner').textContent = this.state.rulerUnit;
      this.drawRulers();
    });

    const cmp = document.getElementById('btnCompare');
    cmp.addEventListener('pointerdown', () => { this.state.comparing = true; this.renderAll(); });
    window.addEventListener('pointerup', () => { if (this.state.comparing) { this.state.comparing = false; this.renderAll(); } });
  }
};

window.addEventListener('DOMContentLoaded', () => window.PS.init());
