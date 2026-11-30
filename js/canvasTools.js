// ===== 畫布互動工具、仿製印章 (S)、選取區、自由變形與裁切模組 (canvasTools.js) =====
window.PS.modules.canvasTools = {
  isDrawing: false,
  lastPt: null,
  stampDelta: null, // 仿製印章取樣點與下筆點的固定向量差 { dx, dy }
  dragState: null,

  init(ps) {
    this.ps = ps;
    this.bindToolButtons();
    this.bindCanvasEvents();
  },

  setTool(tool) {
    const s = this.ps.state;
    s.tool = tool;
    document.querySelectorAll('.tool-btn[data-tool]').forEach(b => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });

    const titles = {
      move: '移動 / 自由變形 (V)',
      marquee: '矩形選取框 (M)',
      lasso: '自由套索選取 (L)',
      wand: '魔術棒容差去背 (W)',
      crop: '畫布裁切工具 (C)',
      stamp: '仿製印章工具 (S — Alt點擊取樣)',
      heal: '污點修復畫筆 (J)',
      inpaint: '智慧內容感知消除 (E)',
      liquify: '液化推擠工具',
      maskbrush: '圖層遮罩黑白畫筆 (B)',
      text: '無損文字工具 (T)'
    };
    document.getElementById('optToolTitle').textContent = titles[tool] || tool;

    // 切換頂部動態選項列顯示
    document.getElementById('stampOptions').classList.toggle('hidden', tool !== 'stamp');
    document.getElementById('selectOptions').classList.toggle('hidden', !['marquee', 'lasso'].includes(tool) && !s.selection);
    document.getElementById('liquifyModes').classList.toggle('hidden', tool !== 'liquify');
    document.getElementById('maskBrushOptions').classList.toggle('hidden', tool !== 'maskbrush');
    document.getElementById('cropOptions').classList.toggle('hidden', tool !== 'crop');

    const brushTools = ['stamp', 'heal', 'inpaint', 'liquify', 'maskbrush'];
    document.getElementById('brushSliders').classList.toggle('hidden', !brushTools.includes(tool));

    if (tool === 'crop' && !s.cropRect) {
      s.cropRect = {
        x: Math.round(s.width * 0.1),
        y: Math.round(s.height * 0.1),
        w: Math.round(s.width * 0.8),
        h: Math.round(s.height * 0.8)
      };
    }
    this.ps.renderOverlays();
  },

  getCanvasPoint(clientX, clientY) {
    const rect = this.ps.dom.mainCanvas.getBoundingClientRect();
    const s = this.ps.state;
    return {
      x: (clientX - rect.left) * (s.width / rect.width),
      y: (clientY - rect.top) * (s.height / rect.height)
    };
  },

  updateLoupe(pt, show) {
    const loupe = document.getElementById('loupe');
    const s = this.ps.state;
    const brushTools = ['stamp', 'heal', 'inpaint', 'liquify', 'maskbrush'];
    if (!show || !brushTools.includes(s.tool)) {
      loupe.classList.add('hidden');
      return;
    }
    loupe.classList.remove('hidden');
    const lctx = document.getElementById('loupeCanvas').getContext('2d');
    lctx.clearRect(0, 0, 112, 112);
    lctx.drawImage(this.ps.dom.mainCanvas, pt.x - 28, pt.y - 28, 56, 56, 0, 0, 112, 112);
  },

  // 檢測是否點擊到目前圖層的 8 個自由變形控制點
  hitTestTransformHandle(pt) {
    const active = this.ps.getActiveLayer();
    if (!active || !active.visible) return null;
    const box = this.ps.getLayerBounds(active);
    const thresh = 14 / this.ps.state.zoom;
    const handles = [
      { id: 'nw', x: box.x, y: box.y },
      { id: 'n',  x: box.x + box.w / 2, y: box.y },
      { id: 'ne', x: box.x + box.w, y: box.y },
      { id: 'e',  x: box.x + box.w, y: box.y + box.h / 2 },
      { id: 'se', x: box.x + box.w, y: box.y + box.h },
      { id: 's',  x: box.x + box.w / 2, y: box.y + box.h },
      { id: 'sw', x: box.x, y: box.y + box.h },
      { id: 'w',  x: box.x, y: box.y + box.h / 2 }
    ];
    for (const h of handles) {
      if (Math.hypot(pt.x - h.x, pt.y - h.y) <= thresh) return h.id;
    }
    if (pt.x >= box.x && pt.x <= box.x + box.w && pt.y >= box.y && pt.y <= box.y + box.h) {
      return 'body';
    }
    return null;
  },

  // ===== 核心畫筆演算：仿製印章 (S)、污點修復 (J)、智慧消除 (E)、液化、遮罩畫筆 (B) =====
  applyBrushStroke(pt) {
    const s = this.ps.state;
    const layer = this.ps.getActiveLayer();
    if (!layer) return;

    const r = s.brushSize;
    const str = s.brushStrength / 100;

    // 1. 圖層遮罩黑白畫筆 (B)
    if (s.tool === 'maskbrush') {
      if (!layer.maskCanvas && this.ps.modules.layersText) {
        this.ps.modules.layersText.addMaskToActiveLayer();
      }
      if (!layer.maskCanvas) return;
      const mctx = layer.maskCanvas.getContext('2d');
      const lx = (pt.x - layer.x) / (layer.scaleX ?? 1);
      const ly = (pt.y - layer.y) / (layer.scaleY ?? 1);
      mctx.save();
      mctx.globalCompositeOperation = s.maskBrushColor === 'black' ? 'destination-out' : 'source-over';
      const grad = mctx.createRadialGradient(lx, ly, r * 0.1, lx, ly, r * 0.65);
      grad.addColorStop(0, `rgba(255,255,255,${str})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.arc(lx, ly, r * 0.65, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();
      this.ps.renderAll();
      return;
    }

    if (layer.type !== 'image' || !layer.canvas) return;
    const lctx = layer.canvas.getContext('2d', { willReadFrequently: true });
    const lx = (pt.x - layer.x) / (layer.scaleX ?? 1);
    const ly = (pt.y - layer.y) / (layer.scaleY ?? 1);

    // 2. 仿製印章工具 (Clone Stamp S)：依據 Alt 取樣向量同步複製紋理
    if (s.tool === 'stamp') {
      if (!s.stampSource || !this.stampDelta) return;
      const sx = lx + this.stampDelta.dx;
      const sy = ly + this.stampDelta.dy;
      const radius = r * 0.6;

      // 建立羽化圓形印章筆刷遮罩
      const stampPatch = document.createElement('canvas');
      stampPatch.width = radius * 2;
      stampPatch.height = radius * 2;
      const pctx = stampPatch.getContext('2d');
      pctx.drawImage(layer.canvas, sx - radius, sy - radius, radius * 2, radius * 2, 0, 0, radius * 2, radius * 2);

      pctx.globalCompositeOperation = 'destination-in';
      const grad = pctx.createRadialGradient(radius, radius, radius * 0.2, radius, radius, radius);
      grad.addColorStop(0, `rgba(0,0,0,${str})`);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      pctx.fillStyle = grad;
      pctx.fillRect(0, 0, radius * 2, radius * 2);

      lctx.drawImage(stampPatch, lx - radius, ly - radius);

      // 同步移動畫布上的取樣源十字準心，方便視覺追蹤
      s.stampSource = { x: pt.x + this.stampDelta.dx * (layer.scaleX ?? 1), y: pt.y + this.stampDelta.dy * (layer.scaleY ?? 1) };
      this.ps.renderAll();
      return;
    }

    // 3. 液化推擠 / 膨脹 / 收縮
    if (s.tool === 'liquify' && this.lastPt) {
      const lastLx = (this.lastPt.x - layer.x) / (layer.scaleX ?? 1);
      const lastLy = (this.lastPt.y - layer.y) / (layer.scaleY ?? 1);
      const dx = (lx - lastLx) * str * 0.8;
      const dy = (ly - lastLy) * str * 0.8;
      const x0 = Math.max(0, Math.floor(lx - r));
      const y0 = Math.max(0, Math.floor(ly - r));
      const w = Math.min(layer.canvas.width - x0, r * 2);
      const h = Math.min(layer.canvas.height - y0, r * 2);
      if (w <= 0 || h <= 0) return;

      const img = lctx.getImageData(x0, y0, w, h);
      const copy = new Uint8ClampedArray(img.data);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dist = Math.hypot(x0 + x - lx, y0 + y - ly);
          if (dist < r) {
            const f = Math.pow(1 - dist / r, 2);
            let sx = x - dx * f, sy = y - dy * f;
            if (s.liquifyMode === 'bloat') {
              sx = x - (x0 + x - lx) * 0.14 * str * f;
              sy = y - (y0 + y - ly) * 0.14 * str * f;
            } else if (s.liquifyMode === 'pucker') {
              sx = x + (x0 + x - lx) * 0.14 * str * f;
              sy = y + (y0 + y - ly) * 0.14 * str * f;
            }
            sx = Math.max(0, Math.min(w - 1, Math.round(sx)));
            sy = Math.max(0, Math.min(h - 1, Math.round(sy)));
            const di = (y * w + x) * 4, si = (sy * w + sx) * 4;
            img.data[di] = copy[si]; img.data[di + 1] = copy[si + 1]; img.data[di + 2] = copy[si + 2];
          }
        }
      }
      lctx.putImageData(img, x0, y0);
    } else if (s.tool === 'heal' || s.tool === 'inpaint') {
      // 4. 污點修復 (J) 與智慧雜物消除 (E)
      const offset = s.tool === 'inpaint' ? r * 1.35 : r * 0.85;
      const sx = Math.max(0, Math.min(layer.canvas.width - r * 1.5, lx - r * 0.65 + offset));
      const sy = Math.max(0, Math.min(layer.canvas.height - r * 1.5, ly - r * 0.65));
      lctx.save();
      lctx.beginPath();
      lctx.arc(lx, ly, r * 0.6, 0, Math.PI * 2);
      lctx.clip();
      lctx.filter = s.tool === 'heal' ? 'blur(3px)' : 'blur(1.5px)';
      lctx.globalAlpha = 0.88;
      lctx.drawImage(layer.canvas, sx, sy, r * 1.2, r * 1.2, lx - r * 0.6, ly - r * 0.6, r * 1.2, r * 1.2);
      lctx.restore();
    }

    this.ps.renderAll();
  },

  // 套用畫布裁切 (C)
  applyCanvasCrop() {
    const s = this.ps.state;
    if (!s.cropRect || s.cropRect.w < 10 || s.cropRect.h < 10) return;
    const { x, y, w, h } = s.cropRect;

    s.layers.forEach(layer => {
      layer.x -= x;
      layer.y -= y;
    });
    s.width = Math.round(w);
    s.height = Math.round(h);
    this.ps.dom.mainCanvas.width = this.ps.dom.overlayCanvas.width = s.width;
    this.ps.dom.mainCanvas.height = this.ps.dom.overlayCanvas.height = s.height;
    s.cropRect = null;
    if (this.ps.modules.faceAi) s.landmarks = this.ps.modules.faceAi.getDefaultLandmarks();

    this.setTool('move');
    this.ps.fitCanvasToScreen();
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  // 清除選取區內像素 (Delete)
  clearSelectionPixels() {
    const s = this.ps.state;
    const layer = this.ps.getActiveLayer();
    if (!s.selection || !layer || layer.type !== 'image') return;
    const lctx = layer.canvas.getContext('2d');
    lctx.save();
    lctx.translate(-layer.x, -layer.y);
    lctx.scale(1 / (layer.scaleX ?? 1), 1 / (layer.scaleY ?? 1));
    lctx.beginPath();
    if (s.selection.type === 'rect') {
      const r = s.selection.rect;
      lctx.rect(r.x, r.y, r.w, r.h);
    } else if (s.selection.type === 'poly') {
      s.selection.points.forEach((p, i) => i === 0 ? lctx.moveTo(p.x, p.y) : lctx.lineTo(p.x, p.y));
      lctx.closePath();
    }
    lctx.clip();
    lctx.clearRect(0, 0, s.width * 2, s.height * 2);
    lctx.restore();
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  bindCanvasEvents() {
    const container = this.ps.dom.container;
    const s = this.ps.state;

    container.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#toolOptionsBar')) return;
      const pt = this.getCanvasPoint(e.clientX, e.clientY);
      this.isDrawing = true;
      this.lastPt = pt;

      // 空白鍵平移畫布
      if (e.button === 1 || s.spacePanning) {
        this.dragState = { mode: 'panCanvas' };
        return;
      }

      // 魔術棒 (W)
      if (s.tool === 'wand' && this.ps.modules.cutout) {
        this.ps.modules.cutout.magicWandCutout(pt);
        this.isDrawing = false;
        return;
      }

      // 仿製印章 (S)：按住 Alt 點擊設定取樣源點
      if (s.tool === 'stamp') {
        if (e.altKey) {
          s.stampSource = { x: pt.x, y: pt.y };
          document.getElementById('stampSourceStatus').textContent = `✓ 已設定取樣點 (${Math.round(pt.x)}, ${Math.round(pt.y)})，放開 Alt 直接塗抹`;
          document.getElementById('stampSourceStatus').className = 'text-emerald';
          this.isDrawing = false;
          this.ps.renderOverlays();
          return;
        }
        if (!s.stampSource) {
          alert('請先按住鍵盤「Alt 鍵」並在畫面上點擊一下，設定要複製的取樣起點！');
          this.isDrawing = false;
          return;
        }
        const layer = this.ps.getActiveLayer();
        const lx = (pt.x - layer.x) / (layer.scaleX ?? 1);
        const ly = (pt.y - layer.y) / (layer.scaleY ?? 1);
        const srcLx = (s.stampSource.x - layer.x) / (layer.scaleX ?? 1);
        const srcLy = (s.stampSource.y - layer.y) / (layer.scaleY ?? 1);
        this.stampDelta = { dx: srcLx - lx, dy: srcLy - ly };
        this.applyBrushStroke(pt);
        this.updateLoupe(pt, true);
        return;
      }

      // 文字工具 (T)
      if (s.tool === 'text' && this.ps.modules.layersText) {
        const txt = prompt('請輸入文字內容：', 'VOGUE STUDIO');
        if (txt && txt.trim()) {
          this.ps.modules.layersText.addTextLayerAt(txt, pt.x, pt.y);
          this.setTool('move');
        }
        this.isDrawing = false;
        return;
      }

      // 矩形選取框 (M)
      if (s.tool === 'marquee') {
        s.selection = { type: 'rect', rect: { x: pt.x, y: pt.y, w: 1, h: 1 } };
        this.dragState = { mode: 'marquee', startPt: pt };
        document.getElementById('selectOptions').classList.remove('hidden');
        return;
      }

      // 自由套索 (L)
      if (s.tool === 'lasso') {
        s.selection = { type: 'poly', points: [{ x: pt.x, y: pt.y }] };
        this.dragState = { mode: 'lasso' };
        document.getElementById('selectOptions').classList.remove('hidden');
        return;
      }

      // 畫布裁切 (C)
      if (s.tool === 'crop') {
        this.dragState = { mode: 'cropNew', startPt: pt };
        return;
      }

      // 移動與八點自由變形 (V)
      if (s.tool === 'move') {
        const hit = this.hitTestTransformHandle(pt);
        const active = this.ps.getActiveLayer();
        if (hit && active) {
          this.dragState = {
            mode: 'transformLayer',
            handle: hit,
            startPt: pt,
            origLayer: { x: active.x, y: active.y, scaleX: active.scaleX ?? 1, scaleY: active.scaleY ?? 1 },
            origBounds: this.ps.getLayerBounds(active)
          };
        } else {
          this.dragState = { mode: 'panCanvas' };
        }
        return;
      }

      // 其他畫筆工具 (heal / inpaint / liquify / maskbrush)
      this.applyBrushStroke(pt);
      this.updateLoupe(pt, true);
    });

    container.addEventListener('pointermove', (e) => {
      const pt = this.getCanvasPoint(e.clientX, e.clientY);
      document.getElementById('infoCoords').textContent = `X: ${Math.round(pt.x)}, Y: ${Math.round(pt.y)}`;

      if (!this.isDrawing) return;
      const ds = this.dragState;

      if (ds?.mode === 'panCanvas') {
        s.panX += e.movementX;
        s.panY += e.movementY;
        this.ps.updateTransform();
        return;
      }

      if (ds?.mode === 'transformLayer') {
        const active = this.ps.getActiveLayer();
        if (!active) return;
        const dx = pt.x - ds.startPt.x;
        const dy = pt.y - ds.startPt.y;
        if (ds.handle === 'body') {
          active.x = ds.origLayer.x + dx;
          active.y = ds.origLayer.y + dy;
        } else {
          const ob = ds.origBounds;
          const baseW = ob.w / ds.origLayer.scaleX;
          const baseH = ob.h / ds.origLayer.scaleY;
          let newW = ob.w, newH = ob.h;
          if (ds.handle.includes('e')) newW = Math.max(12, ob.w + dx);
          if (ds.handle.includes('w')) { newW = Math.max(12, ob.w - dx); active.x = ds.origLayer.x + (ob.w - newW); }
          if (ds.handle.includes('s')) newH = Math.max(12, ob.h + dy);
          if (ds.handle.includes('n')) { newH = Math.max(12, ob.h - dy); active.y = ds.origLayer.y + (ob.h - newH); }

          if (e.shiftKey) {
            const ratio = ob.w / ob.h;
            if (newW / newH > ratio) newW = newH * ratio; else newH = newW / ratio;
          }
          active.scaleX = newW / baseW;
          active.scaleY = newH / baseH;
        }
        this.ps.renderAll();
        return;
      }

      if (ds?.mode === 'marquee') {
        s.selection.rect = {
          x: Math.min(ds.startPt.x, pt.x),
          y: Math.min(ds.startPt.y, pt.y),
          w: Math.abs(pt.x - ds.startPt.x),
          h: Math.abs(pt.y - ds.startPt.y)
        };
        this.ps.renderOverlays();
        return;
      }

      if (ds?.mode === 'lasso') {
        s.selection.points.push({ x: pt.x, y: pt.y });
        this.ps.renderOverlays();
        return;
      }

      if (ds?.mode === 'cropNew') {
        s.cropRect = {
          x: Math.max(0, Math.min(ds.startPt.x, pt.x)),
          y: Math.max(0, Math.min(ds.startPt.y, pt.y)),
          w: Math.min(s.width, Math.abs(pt.x - ds.startPt.x)),
          h: Math.min(s.height, Math.abs(pt.y - ds.startPt.y))
        };
        this.ps.renderOverlays();
        return;
      }

      this.applyBrushStroke(pt);
      this.updateLoupe(pt, true);
      this.lastPt = pt;
    });

    window.addEventListener('pointerup', () => {
      if (this.isDrawing) {
        const shouldSave = ['transformLayer', 'stamp', 'heal', 'inpaint', 'liquify', 'maskbrush'].includes(this.dragState?.mode || s.tool);
        if (shouldSave) this.ps.saveHistory();
        if (this.dragState?.mode === 'marquee' || this.dragState?.mode === 'lasso') {
          this.ps.renderAll();
        }
      }
      this.isDrawing = false;
      this.dragState = null;
      this.updateLoupe(null, false);
    });

    container.addEventListener('wheel', (e) => {
      e.preventDefault();
      s.zoom = Math.max(0.1, Math.min(4, s.zoom * (e.deltaY < 0 ? 1.1 : 0.9)));
      this.ps.updateTransform();
    }, { passive: false });
  },

  bindToolButtons() {
    document.querySelectorAll('.tool-btn[data-tool]').forEach(btn => {
      btn.addEventListener('click', () => this.setTool(btn.dataset.tool));
    });

    document.querySelectorAll('.liq-mode').forEach(b => {
      b.addEventListener('click', () => {
        this.ps.state.liquifyMode = b.dataset.mode;
        document.querySelectorAll('.liq-mode').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      });
    });

    document.querySelectorAll('.mask-color-btn').forEach(b => {
      b.addEventListener('click', () => {
        this.ps.state.maskBrushColor = b.dataset.mcolor;
        document.querySelectorAll('.mask-color-btn').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
      });
    });

    document.getElementById('brushSize').addEventListener('input', (e) => {
      this.ps.state.brushSize = +e.target.value;
      document.getElementById('brushSizeVal').textContent = e.target.value;
    });
    document.getElementById('brushStrength').addEventListener('input', (e) => {
      this.ps.state.brushStrength = +e.target.value;
    });

    document.getElementById('btnDeselect').addEventListener('click', () => {
      this.ps.state.selection = null;
      document.getElementById('selectOptions').classList.add('hidden');
      this.ps.renderAll();
    });
    document.getElementById('btnClearSelection').addEventListener('click', () => this.clearSelectionPixels());
    document.getElementById('btnApplyCrop').addEventListener('click', () => this.applyCanvasCrop());
    document.getElementById('btnCancelCrop').addEventListener('click', () => {
      this.ps.state.cropRect = null;
      this.setTool('move');
    });
  }
};
