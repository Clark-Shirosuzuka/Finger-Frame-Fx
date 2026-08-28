// js/media.js
// Handles the "+ Add Media" upload and fit mode (cover/contain/stretch).
// Rather than threading fit-mode math through every shader, the source is
// pre-composited into a square offscreen canvas each frame (cheap 2D
// drawImage) and *that* is what effects.js uploads as the GL texture — so
// shaders can always assume a plain 0..1 square, and animated GIF / video
// content updates for free since we just redraw whatever the source element
// is currently showing.
//
// When the user hasn't uploaded anything, getFrame() can instead be handed a
// live crop of the camera feed from wherever the tracked box currently sits
// on screen (see app.js's computeCameraCrop). That's what makes the box read
// as a filter over whatever's actually behind it, rather than a floating
// picture — the effect shaders in effects.js don't need to know or care
// which source they're getting, since it's always just "the current square".

const TEX_SIZE = 512;

function createPlaceholder() {
  // Plain gradient + grid only — no text/logo baked into the content, since
  // this is what renders through every effect whenever there's no camera
  // frame available yet to use instead (e.g. camera not started).
  const c = document.createElement('canvas');
  c.width = TEX_SIZE; c.height = TEX_SIZE;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, TEX_SIZE, TEX_SIZE);
  grad.addColorStop(0, '#43eaff');
  grad.addColorStop(1, '#ff3ec9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  ctx.strokeStyle = 'rgba(255,255,255,0.32)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 8; i++) {
    const p = (TEX_SIZE / 8) * i;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, TEX_SIZE); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(TEX_SIZE, p); ctx.stroke();
  }
  return c;
}

export class MediaSource {
  constructor() {
    this.outputCanvas = document.createElement('canvas');
    this.outputCanvas.width = TEX_SIZE;
    this.outputCanvas.height = TEX_SIZE;
    this.ctx = this.outputCanvas.getContext('2d');
    this.fitMode = 'cover';
    this.kind = 'none'; // 'none' | 'image' | 'video'
    this.placeholder = createPlaceholder();
    this.sourceEl = null;
    this.name = null;
    this.objectUrl = null;
  }

  get hasUserMedia() { return this.kind === 'image' || this.kind === 'video'; }

  setFitMode(mode) { this.fitMode = mode; }

  async loadFile(file) {
    // Replace the previous upload cleanly and release its blob URL.
    this.clear();
    if (file.type.startsWith('image/')) {
      const img = await this._loadImage(file);
      this.sourceEl = img;
      this.objectUrl = img.src;
      this.kind = 'image';
      this.name = file.name;
      return { kind: 'image', name: file.name };
    }
    if (file.type.startsWith('video/')) {
      const video = await this._loadVideo(file);
      this.sourceEl = video;
      this.objectUrl = video.src;
      this.kind = 'video';
      this.name = file.name;
      return { kind: 'video', name: file.name };
    }
    throw new Error('Unsupported file type: ' + file.type);
  }

  clear() {
    if (this.sourceEl && this.kind === 'video') {
      try { this.sourceEl.pause(); } catch (_) {}
      try { this.sourceEl.removeAttribute('src'); this.sourceEl.load(); } catch (_) {}
    }
    if (this.objectUrl) {
      try { URL.revokeObjectURL(this.objectUrl); } catch (_) {}
    }
    this.sourceEl = null;
    this.objectUrl = null;
    this.kind = 'none';
    this.name = null;
  }

  _loadImage(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not decode that image.'));
      img.src = URL.createObjectURL(file);
    });
  }

  _loadVideo(file) {
    return new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.autoplay = true;
      video.oncanplay = () => { video.play().catch(() => {}); resolve(video); };
      video.onerror = () => reject(new Error('Could not decode that video.'));
      video.src = URL.createObjectURL(file);
    });
  }

  _drawSquare(source, sw, sh) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
    if (!sw || !sh) return;
    const srcAspect = sw / sh;
    if (this.fitMode === 'stretch') {
      ctx.drawImage(source, 0, 0, TEX_SIZE, TEX_SIZE);
      return;
    }
    if (this.fitMode === 'contain') {
      let dw = TEX_SIZE, dh = TEX_SIZE;
      if (srcAspect > 1) dh = TEX_SIZE / srcAspect; else dw = TEX_SIZE * srcAspect;
      ctx.drawImage(source, (TEX_SIZE - dw) / 2, (TEX_SIZE - dh) / 2, dw, dh);
      return;
    }
    let sx = 0, sy = 0, cropW = sw, cropH = sh; // cover: center-crop to square
    if (srcAspect > 1) { cropW = sh; sx = (sw - cropW) / 2; }
    else { cropH = sw; sy = (sh - cropH) / 2; }
    ctx.drawImage(source, sx, sy, cropW, cropH, 0, 0, TEX_SIZE, TEX_SIZE);
  }

  /**
   * Call once per render frame; returns the square canvas to use as a
   * texture. If the user uploaded media, that always wins (unchanged
   * behavior). Otherwise, when `cameraLens` is given — a live crop of the
   * camera matching the tracked box's current on-screen position — that's
   * drawn instead, so whatever effect is active filters the real view
   * behind the box rather than a separate picture. Falls back to a plain
   * placeholder only when neither is available yet (e.g. camera not
   * started).
   *
   * @param {{video: HTMLVideoElement, crop: {sx:number,sy:number,sw:number,sh:number}, mirrored: boolean}|null} cameraLens
   */
  getFrame(cameraLens) {
    if (this.hasUserMedia) {
      const el = this.sourceEl;
      let sw, sh;
      if (this.kind === 'video') {
        if (!el.videoWidth) return this.outputCanvas;
        sw = el.videoWidth; sh = el.videoHeight;
      } else {
        sw = el.naturalWidth; sh = el.naturalHeight;
      }
      this._drawSquare(el, sw, sh);
      return this.outputCanvas;
    }

    if (cameraLens && cameraLens.crop && cameraLens.video.videoWidth) {
      const { sx, sy, sw, sh } = cameraLens.crop;
      const ctx = this.ctx;
      ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);
      ctx.save();
      if (cameraLens.mirrored) { ctx.translate(TEX_SIZE, 0); ctx.scale(-1, 1); }
      ctx.drawImage(cameraLens.video, sx, sy, sw, sh, 0, 0, TEX_SIZE, TEX_SIZE);
      ctx.restore();
      return this.outputCanvas;
    }

    this._drawSquare(this.placeholder, this.placeholder.width, this.placeholder.height);
    return this.outputCanvas;
  }
}

