// ===== 調色曲線 (Curves)、色彩平衡、銳化、濾鏡與高低頻磨皮模組 (colorFilters.js) =====
window.PS.modules.colorFilters = {
  dragCurveIdx: -1,

  init(ps) {
    this.ps = ps;
    this.drawCurveEditor();
    this.bindEvents();
  },

  clamp(v) {
    return Math.max(0, Math.min(255, Math.round(v)));
  },

  // 依據曲線控制點建構 256 階查找表 (LUT)
  buildCurveLUT(chPts, rgbPts) {
    const lut = new Uint8Array(256);
    const evalPts = (pts, x) => {
      const sorted = [...pts].sort((a, b) => a.x - b.x);
      if (x <= sorted[0].x) return sorted[0].y;
      if (x >= sorted[sorted.length - 1].x) return sorted[sorted.length - 1].y;
      for (let i = 0; i < sorted.length - 1; i++) {
        if (x >= sorted[i].x && x <= sorted[i + 1].x) {
          const t = (x - sorted[i].x) / (sorted[i + 1].x - sorted[i].x);
          // Smoothstep 曲線平滑插值
          const st = t * t * (3 - 2 * t);
          return sorted[i].y + st * (sorted[i + 1].y - sorted[i].y);
        }
      }
      return x;
    };
    for (let i = 0; i < 256; i++) {
      const v1 = evalPts(chPts, i);
      lut[i] = this.clamp(evalPts(rgbPts, v1));
    }
    return lut;
  },

  // 繪製右側調色曲線互動網格與控制點
  drawCurveEditor() {
    const c = document.getElementById('curveCanvas');
    if (!c) return;
    const g = c.getContext('2d');
    const s = this.ps.state;
    g.clearRect(0, 0, c.width, c.height);

    // 4x4 基準網格
    g.strokeStyle = '#2d2d2d';
    g.lineWidth = 1;
    for (let i = 1; i < 4; i++) {
      g.beginPath(); g.moveTo((c.width * i) / 4, 0); g.lineTo((c.width * i) / 4, c.height); g.stroke();
      g.beginPath(); g.moveTo(0, (c.height * i) / 4); g.lineTo(c.width, (c.height * i) / 4); g.stroke();
    }
    // 對角基準線
    g.strokeStyle = '#383838';
    g.beginPath(); g.moveTo(0, c.height); g.lineTo(c.width, 0); g.stroke();

    const activeCh = s.curves.active;
    const lut = this.buildCurveLUT(s.curves[activeCh], [{ x: 0, y: 0 }, { x: 255, y: 255 }]);
    const colors = { rgb: '#ffffff', r: '#f87171', g: '#4ade80', b: '#60a5fa' };

    g.strokeStyle = colors[activeCh];
    g.lineWidth = 2;
    g.beginPath();
    for (let x = 0; x < 256; x += 2) {
      const px = (x / 255) * c.width;
      const py = c.height - (lut[x] / 255) * c.height;
      x === 0 ? g.moveTo(px, py) : g.lineTo(px, py);
    }
    g.stroke();

    s.curves[activeCh].forEach(p => {
      const px = (p.x / 255) * c.width;
      const py = c.height - (p.y / 255) * c.height;
      g.fillStyle = colors[activeCh];
      g.beginPath(); g.arc(px, py, 4.5, 0, Math.PI * 2); g.fill();
    });
  },

  // 套用像素級調色、曲線、濾鏡、高低頻磨皮與銳化 (支援選取框局部套用)
  applyPixelAdjustments() {
    const s = this.ps.state;
    const ctx = this.ps.dom.ctx;
    const p = s.portrait;
    const a = s.adj;
    const f = s.filter;

    // 1. 高低頻無損磨皮 (保留毛孔紋理)
    if (p.smooth > 0) {
      const blurCanvas = document.createElement('canvas');
      blurCanvas.width = s.width; blurCanvas.height = s.height;
      const bctx = blurCanvas.getContext('2d');
      bctx.filter = `blur(${Math.max(2, Math.round(p.smooth * 0.14))}px)`;
      bctx.drawImage(this.ps.dom.mainCanvas, 0, 0);

      const orig = ctx.getImageData(0, 0, s.width, s.height);
      const blur = bctx.getImageData(0, 0, s.width, s.height);
      const od = orig.data, bd = blur.data;
      const smoothRatio = (p.smooth / 100) * 0.72;
      const detailKeep = (p.texture / 100) * 0.55;

      for (let i = 0; i < od.length; i += 4) {
        const r = od[i], g = od[i + 1], b = od[i + 2];
        const isSkin = r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 12;
        if (isSkin) {
          od[i]     = this.clamp(r * (1 - smoothRatio) + bd[i] * smoothRatio + (r - bd[i]) * detailKeep);
          od[i + 1] = this.clamp(g * (1 - smoothRatio) + bd[i + 1] * smoothRatio + (g - bd[i + 1]) * detailKeep);
          od[i + 2] = this.clamp(b * (1 - smoothRatio) + bd[i + 2] * smoothRatio + (b - bd[i + 2]) * detailKeep);
        }
      }
      ctx.putImageData(orig, 0, 0);
    }

    const lutR = this.buildCurveLUT(s.curves.r, s.curves.rgb);
    const lutG = this.buildCurveLUT(s.curves.g, s.curves.rgb);
    const lutB = this.buildCurveLUT(s.curves.b, s.curves.rgb);

    const img = ctx.getImageData(0, 0, s.width, s.height);
    const d = img.data;
    const exp = a.exposure * 1.2;
    const con = (a.contrast + 100) / 100;
    const sat = (a.saturation + 100) / 100;
    const tmp = a.temp * 0.6;
    const wht = p.whiten * 0.35;
    const fi = f.intensity / 100;

    // 若使用者有拉出矩形選取框，則僅針對選取範圍內套用調色曲線
    const selRect = s.selection?.type === 'rect' ? s.selection.rect : null;

    for (let y = 0; y < s.height; y++) {
      for (let x = 0; x < s.width; x++) {
        if (selRect && (x < selRect.x || x > selRect.x + selRect.w || y < selRect.y || y > selRect.y + selRect.h)) {
          continue;
        }
        const i = (y * s.width + x) * 4;
        if (d[i + 3] === 0) continue;

        let r = lutR[d[i]], g = lutG[d[i + 1]], b = lutB[d[i + 2]];
        r = (r + exp + tmp + wht - 128) * con + 128;
        g = (g + exp + wht - 128) * con + 128;
        b = (b + exp - tmp + wht * 1.15 - 128) * con + 128;

        const gray = 0.299 * r + 0.587 * g + 0.114 * b;
        r = gray + (r - gray) * sat;
        g = gray + (g - gray) * sat;
        b = gray + (b - gray) * sat;

        if (f.name !== 'none' && fi > 0) {
          let fr = r, fg = g, fb = b;
          if (f.name === 'cream') { fr = r * 1.04 + 10; fg = g * 1.03 + 8; fb = b * 1.02 + 12; }
          else if (f.name === 'jpfilm') { fr = r * 0.96 + 8; fg = g * 1.02 + 10; fb = b * 1.06 + 14; }
          else if (f.name === 'kcool') { fr = r * 0.98 + 6; fg = g * 1.01 + 8; fb = b * 1.08 + 16; }
          else if (f.name === 'peach') { fr = r * 1.07 + 10; fg = g * 1.01 + 4; fb = b * 1.02 + 6; }
          else if (f.name === 'hkretro') { fr = r * 1.08 + 6; fg = g * 0.98 + 4; fb = b * 0.88; }
          else if (f.name === 'forest') { fr = r * 0.94; fg = g * 1.05 + 6; fb = b * 0.97 + 4; }
          else if (f.name === 'french') { fr = gray * 0.35 + r * 0.65; fg = gray * 0.35 + g * 0.65; fb = gray * 0.32 + b * 0.68 + 6; }
          else if (f.name === 'bw') { fr = fg = fb = gray * 1.05; }
          r = r * (1 - fi) + fr * fi;
          g = g * (1 - fi) + fg * fi;
          b = b * (1 - fi) + fb * fi;
        }

        d[i] = this.clamp(r); d[i + 1] = this.clamp(g); d[i + 2] = this.clamp(b);
      }
    }
    ctx.putImageData(img, 0, 0);

    // 清晰銳化 (Unsharp Mask 近似)
    if (a.sharpen > 0) {
      const amount = (a.sharpen / 100) * 0.45;
      const cur = ctx.getImageData(0, 0, s.width, s.height);
      const sd = cur.data;
      const copy = new Uint8ClampedArray(sd);
      const w = s.width;
      for (let y = 1; y < s.height - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const idx = (y * w + x) * 4;
          for (let c = 0; c < 3; c++) {
            const center = copy[idx + c] * 5;
            const neighbors = copy[idx - 4 + c] + copy[idx + 4 + c] + copy[idx - w * 4 + c] + copy[idx + w * 4 + c];
            sd[idx + c] = this.clamp(copy[idx + c] + (center - neighbors) * amount);
          }
        }
      }
      ctx.putImageData(cur, 0, 0);
    }
  },

  // 將目前的非破壞性調色與曲線「烘焙」寫入目前圖層像素並歸零滑桿
  bakeAdjustmentsToLayer() {
    const layer = this.ps.getActiveLayer();
    if (!layer || layer.type !== 'image') return;
    const lctx = layer.canvas.getContext('2d');
    lctx.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
    lctx.drawImage(this.ps.dom.mainCanvas, -layer.x, -layer.y);

    // 重設調色滑桿與曲線
    const s = this.ps.state;
    Object.keys(s.adj).forEach(k => s.adj[k] = 0);
    document.querySelectorAll('[data-adj]').forEach(inp => { inp.value = 0; inp.nextElementSibling.textContent = 0; });
    ['rgb', 'r', 'g', 'b'].forEach(ch => s.curves[ch] = [{ x: 0, y: 0 }, { x: 255, y: 255 }]);
    s.filter.name = 'none';
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === 'none'));

    this.drawCurveEditor();
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  bindEvents() {
    const c = document.getElementById('curveCanvas');
    const s = this.ps.state;

    c.addEventListener('pointerdown', (e) => {
      const rect = c.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 255;
      const y = 255 - ((e.clientY - rect.top) / rect.height) * 255;
      const pts = s.curves[s.curves.active];
      this.dragCurveIdx = pts.findIndex(p => Math.hypot(p.x - x, p.y - y) < 16);
      if (this.dragCurveIdx === -1) {
        pts.push({ x: Math.round(x), y: Math.round(y) });
        this.dragCurveIdx = pts.length - 1;
      }
      this.drawCurveEditor();
      this.ps.renderAll();
    });

    c.addEventListener('pointermove', (e) => {
      if (this.dragCurveIdx === -1) return;
      const rect = c.getBoundingClientRect();
      const pts = s.curves[s.curves.active];
      pts[this.dragCurveIdx].x = this.clamp(((e.clientX - rect.left) / rect.width) * 255);
      pts[this.dragCurveIdx].y = this.clamp(255 - ((e.clientY - rect.top) / rect.height) * 255);
      this.drawCurveEditor();
      this.ps.renderAll();
    });

    c.addEventListener('dblclick', (e) => {
      const rect = c.getBoundingClientRect();
      const x = ((e.clientX - rect.left) / rect.width) * 255;
      const y = 255 - ((e.clientY - rect.top) / rect.height) * 255;
      const pts = s.curves[s.curves.active];
      const idx = pts.findIndex(p => Math.hypot(p.x - x, p.y - y) < 18);
      if (idx > 0 && idx < pts.length - 1 && pts.length > 2) {
        pts.splice(idx, 1);
        this.drawCurveEditor();
        this.ps.renderAll();
      }
    });

    window.addEventListener('pointerup', () => { this.dragCurveIdx = -1; });

    document.querySelectorAll('.ch-btn').forEach(b => {
      b.addEventListener('click', () => {
        s.curves.active = b.dataset.ch;
        document.querySelectorAll('.ch-btn').forEach(x => x.classList.remove('active'));
        b.classList.add('active');
        this.drawCurveEditor();
      });
    });

    document.getElementById('btnResetCurves').addEventListener('click', () => {
      s.curves[s.curves.active] = [{ x: 0, y: 0 }, { x: 255, y: 255 }];
      this.drawCurveEditor();
      this.ps.renderAll();
    });

    // 曲線預設快捷
    document.querySelectorAll('.curve-preset').forEach(btn => {
      btn.addEventListener('click', () => {
        const cp = btn.dataset.cp;
        if (cp === 'scurve') s.curves.rgb = [{ x: 0, y: 0 }, { x: 64, y: 48 }, { x: 192, y: 210 }, { x: 255, y: 255 }];
        if (cp === 'fade')   s.curves.rgb = [{ x: 0, y: 24 }, { x: 75, y: 82 }, { x: 190, y: 195 }, { x: 255, y: 242 }];
        if (cp === 'bright') s.curves.rgb = [{ x: 0, y: 0 }, { x: 115, y: 145 }, { x: 255, y: 255 }];
        s.curves.active = 'rgb';
        this.drawCurveEditor();
        this.ps.renderAll();
      });
    });

    document.querySelectorAll('[data-adj]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        s.adj[e.target.dataset.adj] = +e.target.value;
        e.target.nextElementSibling.textContent = e.target.value;
        this.ps.renderAll();
      });
    });

    document.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.filter-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        s.filter.name = btn.dataset.filter;
        this.ps.renderAll();
      });
    });

    document.getElementById('filterIntensity').addEventListener('input', (e) => {
      s.filter.intensity = +e.target.value;
      e.target.nextElementSibling.textContent = e.target.value + '%';
      this.ps.renderAll();
    });

    document.getElementById('btnBakeAdjustments').addEventListener('click', () => this.bakeAdjustmentsToLayer());
  }
};
