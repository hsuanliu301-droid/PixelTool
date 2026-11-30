// ===== AI 人像去背、魔術棒容差去背與證件照換底模組 (cutout.js) =====
window.PS.modules.cutout = {
  segmenter: null,

  init(ps) {
    this.ps = ps;
    this.initMediaPipeSegmenter();
    this.bindEvents();
  },

  initMediaPipeSegmenter() {
    if (!window.SelfieSegmentation) return;
    try {
      this.segmenter = new SelfieSegmentation({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/selfie_segmentation/${file}`
      });
      this.segmenter.setOptions({ modelSelection: 1 });
      this.segmenter.onResults((results) => this.onSegmentationResults(results));
    } catch (e) {
      console.warn('SelfieSegmentation 初始化略過', e);
    }
  },

  // 1. MediaPipe AI 人像髮絲級去背
  async runAiPersonCutout() {
    const layer = this.ps.getActiveLayer();
    if (!layer || layer.type !== 'image' || !layer.canvas) {
      alert('請先在「圖層遮罩」分頁選取一張影像圖層！');
      return;
    }
    const statusEl = document.getElementById('infoFaceStatus');
    statusEl.textContent = '⏳ AI 正在進行主體去背...';
    statusEl.className = 'text-amber';

    if (this.segmenter) {
      try {
        await this.segmenter.send({ image: layer.canvas });
        return;
      } catch (err) {
        console.warn('AI 去背推論失敗，改用邊緣色差自動去背', err);
      }
    }
    this.autoCornerCutout();
  },

  onSegmentationResults(results) {
    const layer = this.ps.getActiveLayer();
    const statusEl = document.getElementById('infoFaceStatus');
    if (!layer || !layer.canvas || !results.segmentationMask) {
      statusEl.textContent = '● 去背未完成';
      return;
    }

    // 建立黑白圖層遮罩實現無損髮絲去背（日後仍可用 B 遮罩畫筆微調邊緣）
    const maskC = document.createElement('canvas');
    maskC.width = layer.canvas.width;
    maskC.height = layer.canvas.height;
    const mctx = maskC.getContext('2d');
    mctx.filter = 'blur(1.5px)';
    mctx.drawImage(results.segmentationMask, 0, 0, maskC.width, maskC.height);

    layer.maskCanvas = maskC;
    if (this.ps.modules.layersText) this.ps.modules.layersText.updateLayerPanel();
    this.ps.saveHistory();
    this.ps.renderAll();

    statusEl.textContent = '● AI 主體去背完成 (已建立無損遮罩)';
    statusEl.className = 'text-emerald';
  },

  // 2. 魔術棒點擊容差去背 (W)
  magicWandCutout(pt) {
    const layer = this.ps.getActiveLayer();
    if (!layer || layer.type !== 'image' || !layer.canvas) return;

    const lx = Math.floor((pt.x - layer.x) / (layer.scaleX ?? 1));
    const ly = Math.floor((pt.y - layer.y) / (layer.scaleY ?? 1));
    const w = layer.canvas.width;
    const h = layer.canvas.height;
    if (lx < 0 || lx >= w || ly < 0 || ly >= h) return;

    const lctx = layer.canvas.getContext('2d');
    const img = lctx.getImageData(0, 0, w, h);
    const d = img.data;
    const idx = (ly * w + lx) * 4;
    const tr = d[idx], tg = d[idx + 1], tb = d[idx + 2];
    const tol = parseInt(document.getElementById('bgTolerance').value, 10) || 38;

    for (let i = 0; i < d.length; i += 4) {
      const diff = Math.hypot(d[i] - tr, d[i + 1] - tg, d[i + 2] - tb);
      if (diff < tol) {
        d[i + 3] = 0;
      } else if (diff < tol + 14) {
        d[i + 3] = Math.round(((diff - tol) / 14) * d[i + 3]);
      }
    }
    lctx.putImageData(img, 0, 0);
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  // 3. 以左上角背景色自動去背
  autoCornerCutout() {
    const layer = this.ps.getActiveLayer();
    if (!layer || layer.type !== 'image' || !layer.canvas) return;
    const lctx = layer.canvas.getContext('2d');
    const img = lctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    const d = img.data;
    const br = d[0], bg = d[1], bb = d[2];
    const tol = parseInt(document.getElementById('bgTolerance').value, 10) || 38;

    for (let i = 0; i < d.length; i += 4) {
      const dist = Math.hypot(d[i] - br, d[i + 1] - bg, d[i + 2] - bb);
      if (dist < tol) d[i + 3] = 0;
      else if (dist < tol + 15) d[i + 3] = Math.round(((dist - tol) / 15) * 255);
    }
    lctx.putImageData(img, 0, 0);
    this.ps.saveHistory();
    this.ps.renderAll();
  },

  bindEvents() {
    document.getElementById('btnAiPersonCutout').addEventListener('click', () => this.runAiPersonCutout());
    document.getElementById('btnAutoCutout').addEventListener('click', () => this.autoCornerCutout());

    document.getElementById('bgTolerance').addEventListener('input', (e) => {
      e.target.nextElementSibling.textContent = e.target.value;
    });

    document.querySelectorAll('.bg-preset').forEach(btn => {
      btn.addEventListener('click', () => {
        this.ps.state.bgColor = btn.dataset.bg;
        this.ps.renderAll();
      });
    });

    document.getElementById('btnSelectStamp').addEventListener('click', () => {
      if (this.ps.modules.canvasTools) this.ps.modules.canvasTools.setTool('stamp');
    });
    document.getElementById('btnSelectInpaint').addEventListener('click', () => {
      if (this.ps.modules.canvasTools) this.ps.modules.canvasTools.setTool('inpaint');
    });
  }
};
