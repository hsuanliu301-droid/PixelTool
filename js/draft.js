// ===== 自動暫存草稿模組 (IndexedDB Auto-Save Draft — draft.js) =====
window.PS.modules.draft = {
  DB_NAME: 'PhotoStudioDraftDB',
  STORE_NAME: 'drafts',
  DRAFT_KEY: 'latest_ps_draft',
  saveTimer: null,

  init(ps) {
    this.ps = ps;
    this.injectBadgeUI();
    this.hookSaveTriggers();
    this.restoreDraft();
  },

  injectBadgeUI() {
    const brand = document.querySelector('.ps-brand');
    if (!brand || document.getElementById('psDraftBadge')) return;
    const badge = document.createElement('span');
    badge.id = 'psDraftBadge';
    badge.textContent = '💾 自動草稿就緒';
    badge.title = '所有圖層、遮罩與調色曲線皆自動快取於瀏覽器本機，重整或關閉不遺失；點擊可清除草稿';
    badge.style.cssText = 'font-size:10px;padding:2px 6px;border-radius:4px;background:rgba(56,189,248,0.16);color:#7dd3fc;border:1px solid rgba(56,189,248,0.35);cursor:pointer;font-weight:500;';
    badge.addEventListener('click', () => {
      if (confirm('確定要清除本機自動暫存的多圖層草稿嗎？（不會影響已匯出的成品）')) {
        this.clearDraft();
      }
    });
    brand.appendChild(badge);
  },

  setBadgeStatus(text, isSaving = false) {
    const badge = document.getElementById('psDraftBadge');
    if (!badge) return;
    badge.textContent = text;
    badge.style.color = isSaving ? '#fbbf24' : '#7dd3fc';
  },

  openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(this.DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(this.STORE_NAME)) {
          req.result.createObjectStore(this.STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  },

  hookSaveTriggers() {
    const origSaveHistory = this.ps.saveHistory.bind(this.ps);
    this.ps.saveHistory = () => {
      origSaveHistory();
      this.scheduleSave();
    };

    // 滑桿微調參數時也自動觸發延遲存檔
    document.querySelectorAll('[data-param], [data-mk], [data-adj], #filterIntensity, #layerOpacity').forEach(el => {
      el.addEventListener('change', () => this.scheduleSave());
    });
  },

  scheduleSave() {
    this.setBadgeStatus('⏳ 儲存草稿中...', true);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveNow(), 700);
  },

  async saveNow() {
    try {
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
        savedAt: Date.now(),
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

      const db = await this.openDB();
      const tx = db.transaction(this.STORE_NAME, 'readwrite');
      tx.objectStore(this.STORE_NAME).put(payload, this.DRAFT_KEY);
      tx.oncomplete = () => this.setBadgeStatus('💾 草稿已自動儲存', false);
    } catch (err) {
      console.warn('PhotoStudio 草稿儲存失敗:', err);
    }
  },

  async restoreDraft() {
    try {
      const db = await this.openDB();
      const tx = db.transaction(this.STORE_NAME, 'readonly');
      const req = tx.objectStore(this.STORE_NAME).get(this.DRAFT_KEY);
      req.onsuccess = async () => {
        const data = req.result;
        if (!data || !Array.isArray(data.layers) || data.layers.length === 0) return;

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

        const loadImg = (url) => new Promise((resolve) => {
          if (!url) return resolve(null);
          const img = new Image();
          img.onload = () => {
            const c = document.createElement('canvas');
            c.width = img.width; c.height = img.height;
            c.getContext('2d').drawImage(img, 0, 0);
            resolve(c);
          };
          img.src = url;
        });

        const rebuilt = [];
        for (const item of data.layers) {
          const canvas = await loadImg(item.imageData);
          const maskCanvas = await loadImg(item.maskData);
          rebuilt.push({ ...item, canvas, maskCanvas });
        }
        s.layers = rebuilt;
        s.activeLayerId = rebuilt[rebuilt.length - 1]?.id || null;

        // 同步右側滑桿顯示數值
        document.querySelectorAll('[data-param]').forEach(inp => {
          if (s.portrait[inp.dataset.param] !== undefined) {
            inp.value = s.portrait[inp.dataset.param];
            if (inp.nextElementSibling) inp.nextElementSibling.textContent = inp.value;
          }
        });
        document.querySelectorAll('[data-adj]').forEach(inp => {
          if (s.adj[inp.dataset.adj] !== undefined) {
            inp.value = s.adj[inp.dataset.adj];
            if (inp.nextElementSibling) inp.nextElementSibling.textContent = inp.value;
          }
        });

        if (this.ps.modules.layersText) this.ps.modules.layersText.updateLayerPanel();
        if (this.ps.modules.colorFilters) this.ps.modules.colorFilters.drawCurveEditor();
        if (this.ps.modules.faceAi) s.landmarks = this.ps.modules.faceAi.getDefaultLandmarks();
        this.ps.fitCanvasToScreen();
        this.ps.renderAll();
        this.setBadgeStatus('💾 已還原上次草稿', false);
      };
    } catch (err) {
      console.warn('PhotoStudio 草稿還原失敗:', err);
    }
  },

  async clearDraft() {
    const db = await this.openDB();
    const tx = db.transaction(this.STORE_NAME, 'readwrite');
    tx.objectStore(this.STORE_NAME).delete(this.DRAFT_KEY);
    tx.oncomplete = () => this.setBadgeStatus('💾 草稿已清除', false);
  }
};
