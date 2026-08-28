// Finger Frame FX V7.9.9 recorder — continuous WebCodecs timeline
// Primary path: WebCodecs VideoEncoder -> H.264 -> MP4 via mp4-muxer.
// Fallback: MediaRecorder (native MP4 when available, otherwise WebM).

import { Muxer, ArrayBufferTarget } from 'https://esm.sh/mp4-muxer@5.2.2';

export class Capture {
  constructor({ videoEl, effectCanvas }) {
    this.videoEl = videoEl;
    this.effectCanvas = effectCanvas;
    this.compositor = document.createElement('canvas');
    this.ctx = this.compositor.getContext('2d', { alpha: false, desynchronized: true }) || this.compositor.getContext('2d');
    this.mirrored = true;
    this.recorder = null;
    this.encoder = null;
    this.muxer = null;
    this.target = null;
    this.chunks = [];
    this.recording = false;
    this.recordFps = 30;
    this._timerId = null;
    this._nextAt = 0;
    this._frameIndex = 0;
    this._encodeBusy = false;
    this._lastError = null;
    this._pushInFlight = Promise.resolve();
    this._recordStartMs = 0;
    this._firstEncodedAtMs = null;
    this._encodedFrames = 0;
    this._mode = null;
  }

  setMirrored(v) { this.mirrored = v; }

  _ensureSize() {
    const w = this.effectCanvas.width || 1;
    const h = this.effectCanvas.height || 1;
    if (this.compositor.width !== w || this.compositor.height !== h) {
      this.compositor.width = w;
      this.compositor.height = h;
    }
    return { w, h };
  }

  _composite() {
    const { w, h } = this._ensureSize();
    const ctx = this.ctx;
    ctx.clearRect(0, 0, w, h);

    if (this.videoEl.videoWidth) {
      const vw = this.videoEl.videoWidth, vh = this.videoEl.videoHeight;
      const videoAspect = vw / vh, canvasAspect = w / h;
      let rw, rh, ox, oy;
      if (videoAspect > canvasAspect) { rh = h; rw = h * videoAspect; ox = (w - rw) / 2; oy = 0; }
      else { rw = w; rh = w / videoAspect; ox = 0; oy = (h - rh) / 2; }
      ctx.save();
      if (this.mirrored) { ctx.translate(w, 0); ctx.scale(-1, 1); }
      ctx.drawImage(this.videoEl, ox, oy, rw, rh);
      ctx.restore();
    }
    ctx.drawImage(this.effectCanvas, 0, 0, w, h);
    return this.compositor;
  }

  captureScreenshot() {
    const canvas = this._composite();
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) { reject(new Error('Could not create the image.')); return; }
        resolve({ url: URL.createObjectURL(blob), filename: `finger-frame-fx-${Date.now()}.png` });
      }, 'image/png');
    });
  }

  _pickMimeType() {
    const candidates = ['video/mp4;codecs=avc1.42E01E','video/mp4;codecs=avc1','video/mp4','video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'];
    for (const type of candidates) {
      try { if (window.MediaRecorder?.isTypeSupported(type)) return type; } catch (_) {}
    }
    return '';
  }

  async _pickWebCodecsConfig(w, h) {
    if (!window.VideoEncoder || !window.VideoFrame) return null;
    const candidates = ['avc1.42001f','avc1.4d001f','avc1.64001f'];
    for (const codec of candidates) {
      try {
        const result = await VideoEncoder.isConfigSupported({ codec, width: w, height: h, bitrate: 6_000_000, framerate: this.recordFps });
        if (result?.supported) return { codec, width: w, height: h, bitrate: 6_000_000, framerate: this.recordFps, avc: { format: 'avc' } };
      } catch (_) {}
    }
    return null;
  }

  async isRecordingSupported() {
    const { w, h } = this._ensureSize();
    return !!((window.VideoEncoder && window.VideoFrame && await this._pickWebCodecsConfig(w, h)) || (window.MediaRecorder && this.compositor.captureStream));
  }

  async startRecording() {
    if (this.recording) return;
    const { w, h } = this._ensureSize();

    // Prefer WebCodecs for deterministic frame timestamps and real H.264/MP4 output.
    const config = await this._pickWebCodecsConfig(w, h);
    if (config) {
      this._startWebCodecs(config);
      return;
    }
    this._startMediaRecorder();
  }

  _startWebCodecs(config) {
    this.target = new ArrayBufferTarget();
    this.muxer = new Muxer({
      target: this.target,
      video: { codec: 'avc', width: config.width, height: config.height, frameRate: this.recordFps },
      firstTimestampBehavior: 'strict',
      fastStart: 'in-memory'
    });
    this._lastError = null;
    this._frameIndex = 0;
    this._encodeBusy = false;
    this._pushInFlight = Promise.resolve();
    this._recordStartMs = performance.now();
    this._firstEncodedAtMs = null;
    this._encodedFrames = 0;
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta),
      error: (err) => { this._lastError = err; }
    });
    this.encoder.configure(config);
    this.recording = true;
    this._mode = 'webcodecs';
    this._startFramePump();
  }

  _startMediaRecorder() {
    if (!window.MediaRecorder || !this.compositor.captureStream) throw new Error('Recording is not supported in this browser.');
    this._composite();
    const stream = this.compositor.captureStream(this.recordFps);
    const mimeType = this._pickMimeType();
    this.recorder = new MediaRecorder(stream, { videoBitsPerSecond: 6_000_000, ...(mimeType ? { mimeType } : {}) });
    this.chunks = [];
    this.recorder.ondataavailable = e => { if (e.data?.size) this.chunks.push(e.data); };
    this.recorder.start(250);
    this.recording = true;
    this._mode = 'mediarecorder';
    this._startFramePump();
  }

  _startFramePump() {
    this._nextAt = performance.now();
    const interval = 1000 / this.recordFps;
    const tick = () => {
      if (!this.recording) return;
      const now = performance.now();
      if (now >= this._nextAt) {
        // Do not let the WebCodecs queue grow without bound. If the device encoder
        // is temporarily saturated, skip this scheduled capture rather than queueing
        // hundreds of frames that will later make stop()/flush() fail. The timestamps
        // below are based on real elapsed time, so skipped captures do NOT collapse the
        // resulting MP4 into a few seconds.
        if (this._mode === 'webcodecs') {
          const queueSize = this.encoder?.encodeQueueSize ?? 0;
          if (queueSize < 3) {
            this._pushInFlight = this._pushFrame().catch(err => { this._lastError = err; });
          }
        } else {
          this._pushFrame();
        }
        this._nextAt += interval;
        if (this._nextAt < now - interval * 2) this._nextAt = now + interval;
      }
      this._timerId = setTimeout(tick, Math.max(0, this._nextAt - performance.now()));
    };
    this._timerId = setTimeout(tick, 0);
  }

  async _pushFrame() {
    const canvas = this._composite();
    if (this._mode === 'webcodecs') {
      const nominalDuration = Math.round(1_000_000 / this.recordFps);
      const nowMs = performance.now();
      if (this._firstEncodedAtMs === null) this._firstEncodedAtMs = nowMs;
      const timestamp = Math.max(0, Math.round((nowMs - this._firstEncodedAtMs) * 1000));
      const frame = new VideoFrame(canvas, { timestamp, duration: nominalDuration });
      try {
        this.encoder.encode(frame, { keyFrame: this._encodedFrames === 0 || this._encodedFrames % (this.recordFps * 2) === 0 });
        this._encodedFrames++;
        this._frameIndex++;
      } finally { frame.close(); }
    }
  }

  async stopRecording() {
    if (!this.recording) throw new Error('Not currently recording.');
    this.recording = false;
    if (this._timerId) { clearTimeout(this._timerId); this._timerId = null; }

    if (this._mode === 'webcodecs') {
      try {
        if (this._lastError) throw this._lastError;
        // Let the last scheduled encode call finish before flushing. WebCodecs
        // flush() waits for all queued encode work to complete.
        await this._pushInFlight;
        if (this._lastError) throw this._lastError;
        await this.encoder.flush();
        if (this._lastError) throw this._lastError;
        this.muxer.finalize();
        const blob = new Blob([this.target.buffer], { type: 'video/mp4' });
        if (!blob.size) throw new Error('The MP4 encoder produced an empty file.');
        const result = { url: URL.createObjectURL(blob), filename: `finger-frame-fx-${Date.now()}.mp4`, mimeType: 'video/mp4', fps: this.recordFps, nativeMp4: true, encoder: 'WebCodecs', encodedFrames: this._encodedFrames };
        try { this.encoder.close(); } catch (_) {}
        this._mode = null;
        return result;
      } catch (err) {
        this._lastError = err;
        try { if (this.encoder && this.encoder.state !== 'closed') this.encoder.close(); } catch (_) {}
        this._mode = null;
        throw new Error(`MP4 finalization failed: ${err?.message || err}`);
      }
    }

    return new Promise((resolve, reject) => {
      if (!this.recorder) { reject(new Error('Recorder unavailable.')); return; }
      this.recorder.onstop = () => {
        const type = this.recorder.mimeType || 'video/webm';
        const blob = new Blob(this.chunks, { type });
        const ext = type.includes('mp4') ? 'mp4' : 'webm';
        this._mode = null;
        resolve({ url: URL.createObjectURL(blob), filename: `finger-frame-fx-${Date.now()}.${ext}`, mimeType: type, fps: this.recordFps, nativeMp4: ext === 'mp4', encoder: 'MediaRecorder' });
      };
      this.recorder.onerror = (e) => reject(new Error('MediaRecorder failed while stopping.'));
      this.recorder.stop();
    });
  }

}
