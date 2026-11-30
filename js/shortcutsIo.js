// ===== Photoshop 快捷鍵、剪貼簿貼圖、.psproj 多圖層專案檔與無損匯出模組 (shortcutsIo.js) =====
window.PS.modules.shortcutsIo = {
  init(ps) {
    this.ps = ps;
    this.bindKeyboardShortcuts();
    this.bindFileAndExportUI();
  },

  // 載入圖片檔案為新背景或新圖層
  loadImageFile(file, asNewLayer = false) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext('2d').drawImage(img, 0, 0);

        const s = this.ps.state;
        if (!asNewLayer) {
          s.width = c.width;
          s.height = c.height;
          this.ps.dom.mainCanvas.width = this.ps.dom.overlayCanvas.width = s.width;
          this.ps.dom.mainCanvas.height = this.ps.dom.overlayCanvas.height = s.height;
          s.layers = [];
        }

        if (this.ps.modules.layersText) {
          this.ps.modules.layersText.addLayer(file.name || '貼入圖層', c, 'image');
        }
        if (!asNewLayer && this.ps.modules.faceAi) {
          s.landmarks = this.ps.modules.faceAi.getDefaultLandmarks();
          this.ps.fitCanvasToScreen();
        }
        this.ps.saveHistory();
        this.ps.renderAll();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  },

  // 儲存為日後可繼續編輯的多圖層 .psproj 專案檔
  saveProjectFile() {
    const s = this.ps.state;
    const serializedLayers = s.layers.map(l => ({
      id: l.id,
      name: l.name,
      type: l.type,
      visible: l.visible,
      opacity: l.opacity,
      blend: l.blend,
      x: l.x,
      y: l.y,
      scaleX: l.scaleX ?? 1,
      scaleY: l.scaleY ?? 1,
      rotation: l.rotation ?? 0,
      meta: l.meta || {},
      imageData: l.canvas ? l.canvas.toDataURL('image/png') : null,
      maskData: l.maskCanvas ? l.maskCanvas.toDataURL('image/png') : null
    }));

    const payload = {
      format: 'PhotoStudioProProject',
      version: '1.0',
      savedAt: new Date().toISOString(),
      width: s.width,
      height: s.height,
      bgColor: s.bgColor,
      portrait: s.portrait,
      makeup: s.makeup,
      filter: s.filter,
      adj: s.adj,
      curves: s.curves,
      layers: serializedLayers
    };

    const blob = new Blob([JSON.stringify(payload)], { type: 'application/json;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'PhotoStudio_多圖層專案.psproj';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  },

  // 讀取 .psproj 多圖層專案檔繼續修圖
  openProjectFile(file) {
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data.layers) throw new Error('無效的專案格式');
        const s = this.ps.state;
        s.width = data.width || 900;
        s.height = data.height || 1125;
        this.ps.dom.mainCanvas.width = this.ps.dom.overlayCanvas.width = s.width;
        this.ps.dom.mainCanvas.height = this.ps.dom.overlayCanvas.height = s.height;

        s.bgColor = data.bgColor || 'transparent';
        if (data.portrait) Object.assign(s.portrait, data.portrait);
        if (data.makeup) Object.assign(s.makeup, data.makeup);
        if (data.filter) Object.assign(s.filter, data.filter);
        if (data.adj) Object.assign(s.adj, data.adj);
        if (data.curves) s.curves = data.curves;

        const loadImgToCanvas = (dataUrl) => new Promise((resolve) => {
          if (!dataUrl) return resolve(null);
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            c.getContext('2d').drawImage(img, 0, 0);
            resolve(c);
          };
          img.src = dataUrl;
        });

        const rebuilt = [];
        for (const item of data.layers) {
          const canvas = await loadImgToCanvas(item.imageData);
          const maskCanvas = await loadImgToCanvas(item.maskData);
          rebuilt.push({ ...item, canvas, maskCanvas });
        }
        s.layers = rebuilt;
        s.activeLayerId = rebuilt[rebuilt.length - 1]?.id || null;

        if (this.ps.modules.layersText) this.ps.modules.layersText.updateLayerPanel();
        if (this.ps.modules.colorFilters) this.ps.modules.colorFilters.drawCurveEditor();
        this.ps.fitCanvasToScreen();
        this.ps.saveHistory();
        this.ps.renderAll();
      } catch (_) {
        alert('專案檔讀取失敗，請確認為有效的 .psproj 檔案。');
      }
    };
    reader.readAsText(file);
  },

  bindKeyboardShortcuts() {
    const s = this.ps.state;
    const tools = this.ps.modules.canvasTools;

    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        if (e.key === 'Escape') document.activeElement.blur();
        return;
      }

      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (e.code === 'Space' && !s.spacePanning) {
        e.preventDefault();
        s.spacePanning = true;
        return;
      }

      // 復原 / 重做 (Ctrl + Z / Ctrl + Y)
      if (ctrl && key === 'z') { e.preventDefault(); if (e.shiftKey) this.ps.redo(); else this.ps.undo(); return; }
      if (ctrl && key === 'y') { e.preventDefault(); this.ps.redo(); return; }

      // 複製圖層 (Ctrl + J)
      if (ctrl && key === 'j') {
        e.preventDefault();
        if (this.ps.modules.layersText) this.ps.modules.layersText.duplicateActiveLayer();
        return;
      }

      // 自由變形 (Ctrl + T)
      if (ctrl && key === 't') {
        e.preventDefault();
        tools.setTool('move');
        return;
      }

      // 取消選取 (Ctrl + D)
      if (ctrl && key === 'd') {
        e.preventDefault();
        s.selection = null;
        document.getElementById('selectOptions').classList.add('hidden');
        this.ps.renderAll();
        return;
      }

      // 顯示/隱藏尺標 (Ctrl + R)
      if (ctrl && key === 'r') {
        e.preventDefault();
        s.showRulers = !s.showRulers;
        document.getElementById('chkRulers').checked = s.showRulers;
        this.ps.drawRulers();
        return;
      }

      // 畫布縮放 (Ctrl + + / - / 0)
      if (ctrl && (e.key === '=' || e.key === '+')) { e.preventDefault(); s.zoom = Math.min(4, s.zoom * 1.15); this.ps.updateTransform(); return; }
      if (ctrl && e.key === '-') { e.preventDefault(); s.zoom = Math.max(0.1, s.zoom * 0.85); this.ps.updateTransform(); return; }
      if (ctrl && e.key === '0') { e.preventDefault(); this.ps.fitCanvasToScreen(); return; }

      // 套用/取消裁切
      if (s.tool === 'crop' && e.key === 'Enter') { e.preventDefault(); tools.applyCanvasCrop(); return; }
      if (s.tool === 'crop' && e.key === 'Escape') { e.preventDefault(); s.cropRect = null; tools.setTool('move'); return; }

      // 刪除選區像素 (Delete)
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.selection) {
        e.preventDefault();
        tools.clearSelectionPixels();
        return;
      }

      // 中括號調整筆刷大小 ([ / ])
      if (e.key === '[') {
        s.brushSize = Math.max(6, s.brushSize - 6);
        document.getElementById('brushSize').value = s.brushSize;
        document.getElementById('brushSizeVal').textContent = s.brushSize;
        return;
      }
      if (e.key === ']') {
        s.brushSize = Math.min(200, s.brushSize + 6);
        document.getElementById('brushSize').value = s.brushSize;
        document.getElementById('brushSizeVal').textContent = s.brushSize;
        return;
      }

      // Photoshop 工具單鍵 (V / M / L / W / C / S / J / E / B / T)
      if (!ctrl && !e.altKey) {
        const toolMap = {
          v: 'move',
          m: 'marquee',
          l: 'lasso',
          w: 'wand',
          c: 'crop',
          s: 'stamp',
          j: 'heal',
          e: 'inpaint',
          b: 'maskbrush',
          t: 'text'
        };
        if (toolMap[key]) tools.setTool(toolMap[key]);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') s.spacePanning = false;
    });

    // 支援 Ctrl + V 直接貼上剪貼簿圖片成為新圖層
    window.addEventListener('paste', (e) => {
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) this.loadImageFile(file, true);
          break;
        }
      }
    });
  },

  bindFileAndExportUI() {
    document.getElementById('fileInput').addEventListener('change', (e) => {
      if (e.target.files[0]) this.loadImageFile(e.target.files[0], false);
      e.target.value = '';
    });
    document.getElementById('layerInput').addEventListener('change', (e) => {
      if (e.target.files[0]) this.loadImageFile(e.target.files[0], true);
      e.target.value = '';
    });

    document.getElementById('btnSaveProj').addEventListener('click', () => this.saveProjectFile());
    document.getElementById('btnOpenProj').addEventListener('click', () => document.getElementById('projInput').click());
    document.getElementById('projInput').addEventListener('change', (e) => {
      if (e.target.files[0]) this.openProjectFile(e.target.files[0]);
      e.target.value = '';
    });

    // 新建畫布視窗
    const newModal = document.getElementById('newCanvasModal');
    document.getElementById('btnNewCanvas').addEventListener('click', () => newModal.classList.remove('hidden'));
    document.getElementById('btnCloseNewCanvas').addEventListener('click', () => newModal.classList.add('hidden'));
    document.getElementById('selPsCanvasPreset').addEventListener('change', (e) => {
      const [w, h] = e.target.value.split('x').map(Number);
      document.getElementById('inpNewW').value = w;
      document.getElementById('inpNewH').value = h;
    });
    document.getElementById('btnConfirmNewCanvas').addEventListener('click', () => {
      const w = Math.max(50, parseInt(document.getElementById('inpNewW').value, 10) || 900);
      const h = Math.max(50, parseInt(document.getElementById('inpNewH').value, 10) || 1125);
      const s = this.ps.state;
      s.width = w; s.height = h;
      this.ps.dom.mainCanvas.width = this.ps.dom.overlayCanvas.width = w;
      this.ps.dom.mainCanvas.height = this.ps.dom.overlayCanvas.height = h;
      s.layers = [];
      const blank = document.createElement('canvas');
      blank.width = w; blank.height = h;
      if (this.ps.modules.layersText) this.ps.modules.layersText.addLayer('空白背景層', blank, 'image');
      newModal.classList.add('hidden');
      this.ps.fitCanvasToScreen();
      this.ps.saveHistory();
      this.ps.renderAll();
    });

    // 無損匯出視窗
    const exModal = document.getElementById('exportModal');
    document.getElementById('btnExportModal').addEventListener('click', () => exModal.classList.remove('hidden'));
    document.getElementById('btnCloseExport').addEventListener('click', () => exModal.classList.add('hidden'));
    document.getElementById('exportQuality').addEventListener('input', (e) => {
      document.getElementById('exportQualityVal').textContent = e.target.value + '%';
    });
    document.getElementById('btnConfirmExport').addEventListener('click', () => {
      const fmt = document.getElementById('exportFormat').value;
      const q = parseInt(document.getElementById('exportQuality').value, 10) / 100;
      const scale = parseFloat(document.getElementById('exportScale').value) || 1;
      const s = this.ps.state;
      const out = document.createElement('canvas');
      out.width = Math.round(s.width * scale);
      out.height = Math.round(s.height * scale);
      out.getContext('2d').drawImage(this.ps.dom.mainCanvas, 0, 0, out.width, out.height);
      const ext = fmt.split('/')[1];
      const link = document.createElement('a');
      link.download = `PhotoStudioPro_HD.${ext}`;
      link.href = out.toDataURL(fmt, q);
      link.click();
      exModal.classList.add('hidden');
    });
  }
};
