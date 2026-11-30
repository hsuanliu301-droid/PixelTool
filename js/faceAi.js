// ===== MediaPipe 468 點五官真實偵測、人像塑形與 AI 美妝模組 (faceAi.js) =====
window.PS.modules.faceAi = {
  faceMesh: null,

  init(ps) {
    this.ps = ps;
    this.initMediaPipeFaceMesh();
    this.bindEvents();
  },

  initMediaPipeFaceMesh() {
    if (!window.FaceMesh) return;
    try {
      this.faceMesh = new FaceMesh({
        locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`
      });
      this.faceMesh.setOptions({
        maxNumFaces: 1,
        refineLandmarks: true,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5
      });
      this.faceMesh.onResults((results) => this.onFaceMeshResults(results));
    } catch (e) {
      console.warn('FaceMesh 初始化略過，將使用幾何五官定位', e);
    }
  },

  async detectFaceLandmarks() {
    const statusEl = document.getElementById('infoFaceStatus');
    statusEl.textContent = '⏳ AI 正在分析五官特徵點...';
    statusEl.className = 'text-amber';

    if (this.faceMesh) {
      try {
        await this.faceMesh.send({ image: this.ps.dom.mainCanvas });
        return;
      } catch (err) {
        console.warn('FaceMesh 推論失敗，改用標準人像比例定位', err);
      }
    }
    this.ps.state.landmarks = this.getDefaultLandmarks();
    statusEl.textContent = '● 五官已定位 (標準比例)';
    statusEl.className = 'text-emerald';
    this.ps.renderOverlays();
  },

  onFaceMeshResults(results) {
    const s = this.ps.state;
    const statusEl = document.getElementById('infoFaceStatus');
    const multi = results.multiFaceLandmarks;
    if (!multi || multi.length === 0) {
      s.landmarks = this.getDefaultLandmarks();
      statusEl.textContent = '● 未偵測到正面人臉 (已套用預設網格)';
      statusEl.className = 'text-amber';
      this.ps.renderOverlays();
      return;
    }

    const pts = multi[0];
    const toPx = (idx) => ({ x: pts[idx].x * s.width, y: pts[idx].y * s.height });

    const noseTip = toPx(1);
    const leftEye = toPx(468) || toPx(33);
    const rightEye = toPx(473) || toPx(263);
    const mouthLeft = toPx(61);
    const mouthRight = toPx(291);
    const mouthCenter = { x: (mouthLeft.x + mouthRight.x) / 2, y: (mouthLeft.y + mouthRight.y) / 2 };

    s.landmarks = {
      rawPoints: pts.map(p => ({ x: p.x * s.width, y: p.y * s.height })),
      cx: noseTip.x,
      cy: noseTip.y,
      leftEye,
      rightEye,
      leftBrow: [toPx(70), toPx(105), toPx(107)],
      rightBrow: [toPx(336), toPx(334), toPx(300)],
      nose: noseTip,
      mouth: {
        x: mouthCenter.x,
        y: mouthCenter.y,
        w: Math.hypot(mouthRight.x - mouthLeft.x, mouthRight.y - mouthLeft.y) / 2,
        h: Math.max(10, Math.abs(toPx(14).y - toPx(13).y) * 1.8)
      },
      leftCheek: toPx(234),
      rightCheek: toPx(454),
      chin: toPx(152),
      waistY: Math.min(s.height * 0.85, toPx(152).y + s.height * 0.16),
      legY: Math.min(s.height * 0.9, toPx(152).y + s.height * 0.3)
    };

    statusEl.textContent = '● AI 468 點五官精準鎖定';
    statusEl.className = 'text-emerald';
    this.ps.renderAll();
  },

  getDefaultLandmarks() {
    const s = this.ps.state;
    const cx = s.width / 2, cy = s.height * 0.42;
    return {
      cx, cy,
      leftEye: { x: cx - s.width * 0.075, y: cy - s.height * 0.02 },
      rightEye: { x: cx + s.width * 0.075, y: cy - s.height * 0.02 },
      leftBrow: [{ x: cx - 108, y: cy - 58 }, { x: cx - 68, y: cy - 68 }, { x: cx - 32, y: cy - 56 }],
      rightBrow: [{ x: cx + 32, y: cy - 56 }, { x: cx + 68, y: cy - 68 }, { x: cx + 108, y: cy - 58 }],
      nose: { x: cx, y: cy + s.height * 0.04 },
      mouth: { x: cx, y: cy + s.height * 0.1, w: s.width * 0.05, h: s.height * 0.015 },
      leftCheek: { x: cx - s.width * 0.095, y: cy + s.height * 0.03 },
      rightCheek: { x: cx + s.width * 0.095, y: cy + s.height * 0.03 },
      chin: { x: cx, y: cy + s.height * 0.18 },
      waistY: cy + s.height * 0.3,
      legY: cy + s.height * 0.42
    };
  },

  applyPortraitBokeh(amount) {
    const s = this.ps.state;
    const ctx = this.ps.dom.ctx;
    const lm = s.landmarks || this.getDefaultLandmarks();

    const temp = document.createElement('canvas');
    temp.width = s.width; temp.height = s.height;
    const tctx = temp.getContext('2d');
    tctx.filter = `blur(${Math.round(amount * 24)}px)`;
    tctx.drawImage(this.ps.dom.mainCanvas, 0, 0);

    const mask = document.createElement('canvas');
    mask.width = s.width; mask.height = s.height;
    const mctx = mask.getContext('2d');
    const grad = mctx.createRadialGradient(lm.cx, lm.cy + 60, s.width * 0.22, lm.cx, lm.cy + 60, s.width * 0.62);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,1)');
    mctx.fillStyle = grad;
    mctx.fillRect(0, 0, s.width, s.height);

    tctx.globalCompositeOperation = 'destination-in';
    tctx.drawImage(mask, 0, 0);
    ctx.drawImage(temp, 0, 0);
  },

  applyPortraitWarp() {
    const s = this.ps.state;
    const p = s.portrait;
    const lm = s.landmarks;
    if (!lm) return;
    if (!(p.slimFace || p.bigEyes || p.slimNose || p.smile || p.slimWaist || p.longLegs)) return;

    const ctx = this.ps.dom.ctx;
    const srcData = ctx.getImageData(0, 0, s.width, s.height);
    const dstData = ctx.createImageData(s.width, s.height);
    const src = srcData.data, dst = dstData.data;
    const w = s.width, h = s.height;

    const legStretch = 1 + (p.longLegs / 100) * 0.14;
    const legStart = lm.legY;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sx = x, sy = y;

        if (p.longLegs > 0 && y > legStart) {
          sy = legStart + (y - legStart) / legStretch;
        }
        if (p.bigEyes !== 0) {
          [lm.leftEye, lm.rightEye].forEach(eye => {
            const dx = sx - eye.x, dy = sy - eye.y;
            const dist = Math.hypot(dx, dy), r = w * 0.075;
            if (dist < r) {
              const k = 1 - (p.bigEyes / 100) * 0.32 * Math.pow(1 - dist / r, 1.6);
              sx = eye.x + dx * k; sy = eye.y + dy * k;
            }
          });
        }
        if (p.slimFace !== 0) {
          [lm.leftCheek, lm.rightCheek].forEach(chk => {
            const dx = sx - chk.x, dy = sy - chk.y;
            const dist = Math.hypot(dx, dy), r = w * 0.15;
            if (dist < r) {
              const pull = (p.slimFace / 100) * (w * 0.026) * Math.pow(1 - dist / r, 2);
              sx += (chk.x < lm.cx ? -pull : pull);
            }
          });
        }
        if (p.slimNose !== 0) {
          const dx = sx - lm.nose.x, dy = sy - lm.nose.y;
          const dist = Math.hypot(dx, dy), r = w * 0.06;
          if (dist < r) {
            const k = 1 + (p.slimNose / 100) * 0.28 * Math.pow(1 - dist / r, 2);
            sx = lm.nose.x + dx * k;
          }
        }
        if (p.smile !== 0) {
          [-1, 1].forEach(side => {
            const cornerX = lm.mouth.x + side * lm.mouth.w;
            const dist = Math.hypot(sx - cornerX, sy - lm.mouth.y), r = w * 0.055;
            if (dist < r) sy += (p.smile / 100) * (h * 0.015) * Math.pow(1 - dist / r, 2);
          });
        }
        if (p.slimWaist > 0) {
          [-1, 1].forEach(side => {
            const wx = lm.cx + side * (w * 0.18);
            const dist = Math.hypot(sx - wx, sy - lm.waistY), r = w * 0.16;
            if (dist < r) sx += side * (p.slimWaist / 100) * (w * 0.035) * Math.pow(1 - dist / r, 2);
          });
        }

        sx = Math.max(0, Math.min(w - 1, Math.round(sx)));
        sy = Math.max(0, Math.min(h - 1, Math.round(sy)));
        const di = (y * w + x) * 4, si = (sy * w + sx) * 4;
        dst[di] = src[si]; dst[di + 1] = src[si + 1]; dst[di + 2] = src[si + 2]; dst[di + 3] = src[si + 3];
      }
    }
    ctx.putImageData(dstData, 0, 0);
  },

  applyAutoMakeup() {
    const s = this.ps.state;
    const m = s.makeup;
    const lm = s.landmarks;
    if (!lm) return;

    const ctx = this.ps.dom.ctx;
    ctx.save();

    if (m.foundation > 0 || s.portrait.darkCircle > 0) {
      const alpha = Math.max(m.foundation * 0.0022, s.portrait.darkCircle * 0.0025);
      ctx.globalCompositeOperation = 'soft-light';
      ctx.fillStyle = `rgba(255, 240, 230, ${alpha})`;
      ctx.beginPath(); ctx.ellipse(lm.cx, lm.cy, s.width * 0.16, s.height * 0.17, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (m.lens > 0) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = (m.lens / 100) * 0.65;
      [lm.leftEye, lm.rightEye].forEach(eye => {
        ctx.fillStyle = m.lensColor;
        ctx.beginPath(); ctx.arc(eye.x, eye.y, 13, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#000';
        ctx.beginPath(); ctx.arc(eye.x, eye.y, 6, 0, Math.PI * 2); ctx.fill();
      });
    }
    if (m.eyeshadow > 0) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = (m.eyeshadow / 100) * 0.45;
      [lm.leftEye, lm.rightEye].forEach(eye => {
        const grad = ctx.createRadialGradient(eye.x, eye.y - 6, 6, eye.x, eye.y - 6, 44);
        grad.addColorStop(0, '#b56565'); grad.addColorStop(1, 'rgba(181,101,101,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.ellipse(eye.x, eye.y - 6, 44, 24, 0, 0, Math.PI * 2); ctx.fill();
      });
    }
    if (m.eyeliner > 0) {
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = (m.eyeliner / 100) * 0.85;
      ctx.strokeStyle = '#1f1614'; ctx.lineWidth = 3.5;
      [lm.leftEye, lm.rightEye].forEach(eye => {
        ctx.beginPath(); ctx.arc(eye.x, eye.y - 1, 33, Math.PI * 1.1, Math.PI * 1.92); ctx.stroke();
      });
    }
    if (m.brow > 0) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = (m.brow / 100) * 0.55;
      ctx.strokeStyle = '#3d2c24'; ctx.lineWidth = 9; ctx.lineCap = 'round';
      [lm.leftBrow, lm.rightBrow].forEach(pts => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        const archY = m.browStyle === 'flat' ? pts[1].y + 5 : (m.browStyle === 'arch' ? pts[1].y - 6 : pts[1].y);
        ctx.quadraticCurveTo(pts[1].x, archY, pts[2].x, pts[2].y);
        ctx.stroke();
      });
    }
    if (m.blush > 0) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = (m.blush / 100) * 0.42;
      const offsetY = m.blushStyle === 'drunk' ? -18 : (m.blushStyle === 'contour' ? 12 : 0);
      [lm.leftCheek, lm.rightCheek].forEach(chk => {
        const grad = ctx.createRadialGradient(chk.x, chk.y + offsetY, 5, chk.x, chk.y + offsetY, 52);
        grad.addColorStop(0, '#e87a7a'); grad.addColorStop(1, 'rgba(232,122,122,0)');
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(chk.x, chk.y + offsetY, 52, 0, Math.PI * 2); ctx.fill();
      });
    }
    if (m.contour > 0) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = (m.contour / 100) * 0.35;
      ctx.strokeStyle = '#8c6249'; ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(lm.nose.x - 16, lm.nose.y - 55); ctx.lineTo(lm.nose.x - 16, lm.nose.y); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(lm.nose.x + 16, lm.nose.y - 55); ctx.lineTo(lm.nose.x + 16, lm.nose.y); ctx.stroke();
    }
    if (m.lipstick > 0) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.globalAlpha = (m.lipstick / 100) * 0.72;
      ctx.fillStyle = m.lipColor;
      const scale = m.lipFinish === 'gradient' ? 0.68 : 1;
      ctx.beginPath();
      ctx.ellipse(lm.mouth.x, lm.mouth.y, lm.mouth.w * scale, lm.mouth.h * scale, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  },

  drawOverlayLandmarks(octx) {
    if (!document.getElementById('chkShowLandmarks')?.checked || !this.ps.state.landmarks) return;
    const lm = this.ps.state.landmarks;
    octx.save();
    octx.fillStyle = '#38bdf8';
    if (lm.rawPoints) {
      lm.rawPoints.forEach((pt, idx) => {
        if (idx % 3 === 0) { octx.beginPath(); octx.arc(pt.x, pt.y, 2, 0, Math.PI * 2); octx.fill(); }
      });
    } else {
      [lm.leftEye, lm.rightEye, lm.nose, lm.mouth, lm.leftCheek, lm.rightCheek, lm.chin].forEach(pt => {
        octx.beginPath(); octx.arc(pt.x, pt.y, 5, 0, Math.PI * 2); octx.fill();
      });
    }
    octx.restore();
  },

  bindEvents() {
    const s = this.ps.state;
    document.getElementById('btnAiDetect').addEventListener('click', () => this.detectFaceLandmarks());
    document.getElementById('chkShowLandmarks').addEventListener('change', () => this.ps.renderOverlays());

    document.querySelectorAll('[data-param]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        s.portrait[e.target.dataset.param] = +e.target.value;
        e.target.nextElementSibling.textContent = e.target.value;
        this.ps.renderAll();
      });
    });

    document.getElementById('btnResetPortrait').addEventListener('click', () => {
      Object.keys(s.portrait).forEach(k => s.portrait[k] = k === 'texture' ? 75 : 0);
      document.querySelectorAll('[data-param]').forEach(inp => { inp.value = s.portrait[inp.dataset.param]; inp.nextElementSibling.textContent = inp.value; });
      this.ps.renderAll();
    });

    document.querySelectorAll('[data-mk]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        s.makeup[e.target.dataset.mk] = +e.target.value;
        if (e.target.nextElementSibling) e.target.nextElementSibling.textContent = e.target.value;
        this.ps.renderAll();
      });
    });

    const PRESETS = {
      natural: { foundation: 35, brow: 30, eyeshadow: 20, eyeliner: 25, lens: 20, blush: 25, contour: 20, lipstick: 35, lipColor: '#e07a5f', lipFinish: 'glossy' },
      peach:   { foundation: 45, brow: 35, eyeshadow: 45, eyeliner: 35, lens: 35, blush: 55, contour: 25, lipstick: 55, lipColor: '#e07a5f', lipFinish: 'glossy' },
      korean:  { foundation: 60, brow: 40, eyeshadow: 35, eyeliner: 45, lens: 50, blush: 30, contour: 40, lipstick: 60, lipColor: '#d96b6b', lipFinish: 'gradient' },
      tipsy:   { foundation: 40, brow: 30, eyeshadow: 50, eyeliner: 30, lens: 40, blush: 70, blushStyle: 'drunk', contour: 20, lipstick: 65, lipColor: '#c93b4b', lipFinish: 'glossy' },
      smoky:   { foundation: 50, brow: 65, eyeshadow: 75, eyeliner: 80, lens: 65, lensColor: '#5b6d7c', blush: 35, contour: 65, lipstick: 60, lipColor: '#d96b6b', lipFinish: 'matte' },
      hk:      { foundation: 55, brow: 70, eyeshadow: 55, eyeliner: 75, lens: 30, blush: 40, contour: 60, lipstick: 85, lipColor: '#8e2430', lipFinish: 'matte' }
    };

    document.querySelectorAll('#makeupPresets .preset-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        Object.assign(s.makeup, PRESETS[btn.dataset.preset]);
        document.querySelectorAll('[data-mk]').forEach(inp => {
          inp.value = s.makeup[inp.dataset.mk];
          if (inp.nextElementSibling) inp.nextElementSibling.textContent = inp.value;
        });
        this.ps.renderAll();
      });
    });

    document.getElementById('btnClearMakeup').addEventListener('click', () => {
      Object.keys(s.makeup).forEach(k => { if (typeof s.makeup[k] === 'number') s.makeup[k] = 0; });
      document.querySelectorAll('[data-mk]').forEach(inp => { inp.value = 0; if (inp.nextElementSibling) inp.nextElementSibling.textContent = 0; });
      this.ps.renderAll();
    });

    document.querySelectorAll('#lipColors button').forEach(b => b.addEventListener('click', () => { s.makeup.lipColor = b.dataset.color; this.ps.renderAll(); }));
    document.getElementById('mkLipFinish').addEventListener('change', e => { s.makeup.lipFinish = e.target.value; this.ps.renderAll(); });
    document.getElementById('mkBrowStyle').addEventListener('change', e => { s.makeup.browStyle = e.target.value; this.ps.renderAll(); });
    document.getElementById('mkLensColor').addEventListener('change', e => { s.makeup.lensColor = e.target.value; this.ps.renderAll(); });
    document.getElementById('mkBlushStyle').addEventListener('change', e => { s.makeup.blushStyle = e.target.value; this.ps.renderAll(); });
  }
};
