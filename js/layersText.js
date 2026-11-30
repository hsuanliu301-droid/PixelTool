// ===== 多圖層管理、圖層遮罩與多源字體文字圖層模組 (layersText.js) =====
window.PS.modules.layersText = {
  loadedGoogleFonts: new Set(),

  googleFontMap: {
    "'Noto Sans TC', sans-serif": 'Noto+Sans+TC:wght@400;700;900',
    "'Noto Serif TC', serif": 'Noto+Serif+TC:wght@400;700;900',
    "'LXGW WenKai TC', cursive": 'LXGW+WenKai+TC:wght@400;700',
    "'Chocolate Classical Sans', sans-serif": 'Chocolate+Classical+Sans',
    "'Cactus Classical Serif', serif": 'Cactus+Classical+Serif',
    "'Zen Maru Gothic', sans-serif": 'Zen+Maru+Gothic:wght@400;700;900',
    "'Dela Gothic One', sans-serif": 'Dela+Gothic+One',
    "'Playfair Display', serif": 'Playfair+Display:wght@400;700;900',
    "'Montserrat', sans-serif": 'Montserrat:wght@400;700;900',
    "'Bebas Neue', sans-serif": 'Bebas+Neue'
  },

  init(ps) {
    this.ps = ps;
    this.ensureGoogleFont("'Noto Sans TC', sans-serif");
    this.bindEvents();
  },

  ensureGoogleFont(fontCss) {
    const slug = this.googleFontMap[fontCss];
    if (!slug || this.loadedGoogleFonts.has(slug)) return;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${slug}&display=swap`;
    document.head.appendChild(link);
    this.loadedGoogleFonts.add(slug);
  },

  addLayer(name, sourceCanvas, type = 'image', meta = {}) {
    const s = this.ps.state;
    const id = 'layer_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    s.layers.push({
      id,
      name,
      canvas: sourceCanvas,
      maskCanvas: null,
      visible: true,
      opacity: 1,
      blend: 'source-over',
      type,
      x: 0,
      y: 0,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      meta
    });
    s.activeLayerId = id;
    this.updateLayerPanel();
    return id;
  },

  addTextLayerAt(text, x, y) {
    const s = this.ps.state;
    const fontFamily = document.getElementById('selPsFontFamily').value;
    const color = document.getElementById('textLayerColor').value || '#ffffff';
    const size = Math.max(10, parseInt(document.getElementById('inpPsTextSize').value, 10) || 64);
    this.ensureGoogleFont(fontFamily);

    const id = 'layer_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    s.layers.push({
      id,
      name: `文字: ${text.slice(0, 12)}`,
      canvas: null,
      maskCanvas: null,
      visible: true,
      opacity: 1,
      blend: 'source-over',
      type: 'text',
      x,
      y,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      meta: { text, color, size, fontFamily }
    });
    s.activeLayerId = id;
    this.updateLayerPanel();
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  // 為目前選取圖層建立全白無損遮罩，並自動切換至遮罩黑白畫筆 (B)
  addMaskToActiveLayer() {
    const layer = this.ps.getActiveLayer();
    if (!layer || layer.type !== 'image' || !layer.canvas) {
      alert('請先選取一個影像圖層再新增遮罩！');
      return;
    }
    if (!layer.maskCanvas) {
      const mc = document.createElement('canvas');
      mc.width = layer.canvas.width;
      mc.height = layer.canvas.height;
      const mctx = mc.getContext('2d');
      mctx.fillStyle = '#ffffff';
      mctx.fillRect(0, 0, mc.width, mc.height);
      layer.maskCanvas = mc;
      this.updateLayerPanel();
      this.ps.saveHistory();
    }
    if (this.ps.modules.canvasTools) {
      this.ps.modules.canvasTools.setTool('maskbrush');
    }
  },

  // 複製目前圖層 (Ctrl + J)
  duplicateActiveLayer() {
    const s = this.ps.state;
    const src = this.ps.getActiveLayer();
    if (!src) return;

    let cCopy = null, mCopy = null;
    if (src.canvas) {
      cCopy = document.createElement('canvas');
      cCopy.width = src.canvas.width; cCopy.height = src.canvas.height;
      cCopy.getContext('2d').drawImage(src.canvas, 0, 0);
    }
    if (src.maskCanvas) {
      mCopy = document.createElement('canvas');
      mCopy.width = src.maskCanvas.width; mCopy.height = src.maskCanvas.height;
      mCopy.getContext('2d').drawImage(src.maskCanvas, 0, 0);
    }

    const newId = 'layer_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    const idx = s.layers.findIndex(l => l.id === src.id);
    const clone = {
      ...src,
      id: newId,
      name: `${src.name} 拷貝`,
      canvas: cCopy,
      maskCanvas: mCopy,
      x: src.x + 16,
      y: src.y + 16,
      meta: JSON.parse(JSON.stringify(src.meta || {}))
    };
    s.layers.splice(idx + 1, 0, clone);
    s.activeLayerId = newId;
    this.updateLayerPanel();
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  moveActiveLayerUp() {
    const s = this.ps.state;
    const idx = s.layers.findIndex(l => l.id === s.activeLayerId);
    if (idx >= 0 && idx < s.layers.length - 1) {
      [s.layers[idx], s.layers[idx + 1]] = [s.layers[idx + 1], s.layers[idx]];
      this.updateLayerPanel();
      this.ps.saveHistory();
      this.ps.renderAll();
    }
  },

  deleteActiveLayer() {
    const s = this.ps.state;
    if (s.layers.length <= 1) {
      alert('至少需保留一個背景圖層！');
      return;
    }
    s.layers = s.layers.filter(l => l.id !== s.activeLayerId);
    s.activeLayerId = s.layers[s.layers.length - 1].id;
    this.updateLayerPanel();
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  updateLayerPanel() {
    const list = document.getElementById('layerList');
    if (!list) return;
    const s = this.ps.state;
    list.innerHTML = '';

    [...s.layers].reverse().forEach(l => {
      const row = document.createElement('div');
      row.className = 'layer-row' + (l.id === s.activeLayerId ? ' active' : '');
      const maskBadge = l.maskCanvas ? ' [🎭遮罩]' : '';
      row.innerHTML = `
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">${l.name}${maskBadge}</span>
        <button class="link-btn" title="顯示/隱藏圖層">${l.visible ? '👁' : '🚫'}</button>
      `;
      row.addEventListener('click', () => {
        s.activeLayerId = l.id;
        document.getElementById('layerBlendMode').value = l.blend || 'source-over';
        document.getElementById('layerOpacity').value = Math.round((l.opacity ?? 1) * 100);
        this.updateLayerPanel();
        this.ps.renderOverlays();
      });
      row.querySelector('button').addEventListener('click', (e) => {
        e.stopPropagation();
        l.visible = !l.visible;
        this.updateLayerPanel();
        this.ps.renderAll();
      });
      list.appendChild(row);
    });
  },

  async loadLocalSystemFonts() {
    if (!('queryLocalFonts' in window)) {
      alert('目前瀏覽器不支援直接讀取本機系統字體（建議使用最新版 Chrome 或 Edge），或請直接點擊右側「+ 匯入字型檔」載入 .ttf / .otf！');
      return;
    }
    try {
      const fonts = await window.queryLocalFonts();
      const group = document.getElementById('optPsLocalFonts');
      group.innerHTML = '';
      const seen = new Set();
      fonts.forEach(f => {
        if (seen.has(f.family)) return;
        seen.add(f.family);
        const opt = document.createElement('option');
        opt.value = `'${f.family}', sans-serif`;
        opt.textContent = `${f.fullName || f.family} (本機)`;
        group.appendChild(opt);
      });
      alert(`已成功載入 ${seen.size} 款電腦本機字體！`);
    } catch (_) {
      alert('請在瀏覽器提示視窗中允許讀取本機字體權限。');
    }
  },

  importCustomFontFile(file) {
    const reader = new FileReader();
    reader.onload = async (ev) => {
      const fontName = file.name.replace(/\.[^/.]+$/, '');
      try {
        const face = new FontFace(fontName, ev.target.result);
        await face.load();
        document.fonts.add(face);
        const group = document.getElementById('optPsCustomFonts');
        const opt = document.createElement('option');
        opt.value = `'${fontName}', sans-serif`;
        opt.textContent = `${fontName} (自訂匯入)`;
        group.appendChild(opt);
        document.getElementById('selPsFontFamily').value = opt.value;
        alert(`已將「${fontName}」加入字體資料庫！`);
      } catch (_) {
        alert('字型檔載入失敗，請確認檔案為有效的 .ttf / .otf / .woff 格式。');
      }
    };
    reader.readAsArrayBuffer(file);
  },

  bindEvents() {
    document.getElementById('layerBlendMode').addEventListener('change', (e) => {
      const layer = this.ps.getActiveLayer();
      if (layer) { layer.blend = e.target.value; this.ps.saveHistory(); this.ps.renderAll(); }
    });

    document.getElementById('layerOpacity').addEventListener('input', (e) => {
      const layer = this.ps.getActiveLayer();
      if (layer) { layer.opacity = +e.target.value / 100; this.ps.renderAll(); }
    });

    document.getElementById('btnAddLayerMask').addEventListener('click', () => this.addMaskToActiveLayer());
    document.getElementById('btnDuplicateLayer').addEventListener('click', () => this.duplicateActiveLayer());
    document.getElementById('btnLayerUp').addEventListener('click', () => this.moveActiveLayerUp());
    document.getElementById('btnDeleteLayer').addEventListener('click', () => this.deleteActiveLayer());

    document.getElementById('btnAddText').addEventListener('click', () => {
      const txt = document.getElementById('textLayerInput').value.trim() || 'VOGUE PORTRAIT';
      const s = this.ps.state;
      this.addTextLayerAt(txt, Math.round(s.width * 0.14), Math.round(s.height * 0.16));
    });

    document.getElementById('selPsFontFamily').addEventListener('change', (e) => {
      this.ensureGoogleFont(e.target.value);
      const layer = this.ps.getActiveLayer();
      if (layer && layer.type === 'text') {
        layer.meta.fontFamily = e.target.value;
        this.ps.renderAll();
      }
    });

    document.getElementById('btnPsLoadLocalFonts').addEventListener('click', () => this.loadLocalSystemFonts());
    document.getElementById('btnPsImportFont').addEventListener('click', () => document.getElementById('psFontInput').click());
    document.getElementById('psFontInput').addEventListener('change', (e) => {
      if (e.target.files[0]) this.importCustomFontFile(e.target.files[0]);
      e.target.value = '';
    });
  }
};
