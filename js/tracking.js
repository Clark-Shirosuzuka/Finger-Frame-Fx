// js/tracking.js
// Owns: camera stream, MediaPipe GestureRecognizer, landmark->screen mapping,
// corner extraction for the active frame mode, adaptive smoothing, gesture
// stabilization, and lost-hand fade behavior.
//
// Pinned CDN version — bump both lines together if you upgrade.
const MEDIAPIPE_VERSION = '0.10.35';
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task';

const LM = { WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_TIP: 12, RING_TIP: 16, PINKY_TIP: 20 };

// MediaPipe's canned gesture classifier only knows these 7 shapes (+ "None").
// "Pinch" and "OK" are not in its vocabulary, so they're detected below via
// hand-geometry heuristics, and only consulted when the model itself reports
// no confident canned gesture for that hand (see resolveHandGesture).
export const GESTURE_EFFECT_MAP = {
  Open_Palm: 'scan',
  Victory: 'vibrant',
  Closed_Fist: 'glitch',
  Thumb_Up: 'glow',
  Thumb_Down: 'ripple',
  Pointing_Up: 'hologram',
  ILoveYou: 'chroma',
  Pinch: 'zoom',
  OK: 'portal',
  Three_Fingers: 'thermal',
  Rock: 'prism',
  Middle_Finger: 'invert',
  Four_Fingers: 'glass',
};

export const GESTURE_DISPLAY = {
  Open_Palm: { icon: '🖐', label: 'OPEN PALM' },
  Victory: { icon: '✌️', label: 'VICTORY' },
  Closed_Fist: { icon: '✊', label: 'FIST' },
  Thumb_Up: { icon: '👍', label: 'THUMBS UP' },
  Thumb_Down: { icon: '👎', label: 'THUMBS DOWN' },
  Pointing_Up: { icon: '☝️', label: 'ONE FINGER' },
  ILoveYou: { icon: '🤟', label: 'I-LOVE-YOU' },
  Pinch: { icon: '🤏', label: 'PINCH' },
  OK: { icon: '👌', label: 'OK' },
  Three_Fingers: { icon: '🖖', label: 'THREE FINGERS' },
  Rock: { icon: '🤘', label: 'ROCK' },
  Middle_Finger: { icon: '🖕', label: 'MIDDLE FINGER' },
  Four_Fingers: { icon: '🖐️', label: 'FOUR FINGERS' },
};

/* ---------------------------- geometry helpers --------------------------- */

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function handSpan(landmarks) {
  // wrist -> middle-finger-MCP as a scale reference so heuristics are
  // roughly distance-from-camera invariant. Approximate (normalized-space
  // distance, not corrected for aspect ratio) — good enough for thresholds.
  return dist(landmarks[LM.WRIST], landmarks[9]) || 0.001;
}

function isExtended(landmarks, tipIdx, pipIdx) {
  return dist(landmarks[tipIdx], landmarks[LM.WRIST]) > dist(landmarks[pipIdx], landmarks[LM.WRIST]);
}

function detectPinch(landmarks) {
  const span = handSpan(landmarks);
  return dist(landmarks[LM.THUMB_TIP], landmarks[LM.INDEX_TIP]) / span < 0.35;
}

function detectOK(landmarks) {
  const span = handSpan(landmarks);
  const pinchD = dist(landmarks[LM.THUMB_TIP], landmarks[LM.INDEX_TIP]) / span;
  return pinchD < 0.45 &&
    isExtended(landmarks, 12, 10) &&
    isExtended(landmarks, 16, 14) &&
    isExtended(landmarks, 20, 18);
}

function detectThreeFingers(landmarks) {
  const span = handSpan(landmarks);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  // Allow the thumb to be open because the other hand may still need its
  // thumb/index corner spread for the frame. The three middle fingers are the
  // identifying part of this gesture.
  return index && middle && ring && !pinky &&
    dist(landmarks[LM.MIDDLE_TIP], landmarks[LM.WRIST]) / span > 1.55;
}

function detectILoveYou(landmarks) {
  const thumb = isExtended(landmarks, 4, 3);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  const span = handSpan(landmarks);
  // I-Love-You has thumb + index + pinky extended while middle/ring stay
  // folded. Recognize it before Rock so the two gestures cannot collide.
  return thumb && index && pinky && !middle && !ring &&
    dist(landmarks[LM.THUMB_TIP], landmarks[LM.PINKY_TIP]) / span > 0.85;
}

function detectMiddleFinger(landmarks) {
  const thumb = isExtended(landmarks, 4, 3);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  const span = handSpan(landmarks);
  // Middle finger only: the identifying finger is clearly extended while
  // the other four stay folded. A small tip-to-wrist distance margin keeps
  // slightly bent middle fingers from being mistaken for the gesture.
  return middle && !index && !ring && !pinky && !thumb &&
    dist(landmarks[LM.MIDDLE_TIP], landmarks[LM.WRIST]) / span > 1.45;
}

function detectFourFingers(landmarks) {
  const thumb = isExtended(landmarks, 4, 3);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  // Four-finger gesture: index + middle + ring + pinky extended, thumb folded.
  // This is checked before MediaPipe's Open_Palm result so a tucked thumb can
  // intentionally select the new four-finger gesture instead.
  return index && middle && ring && pinky && !thumb;
}

function detectRock(landmarks) {
  const thumb = isExtended(landmarks, 4, 3);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  // Rock is intentionally stricter about the thumb. Without this distinction
  // an I-Love-You pose (thumb + index + pinky) is also seen as Rock and Prism
  // incorrectly overwrites Chroma.
  return index && pinky && !middle && !ring && !thumb &&
    dist(landmarks[LM.INDEX_TIP], landmarks[LM.PINKY_TIP]) / handSpan(landmarks) > 0.65;
}


function detectPinkyShortcut(landmarks) {
  const thumb = isExtended(landmarks, 4, 3);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  return pinky && !index && !middle && !ring && !thumb;
}

function detectPinkyRingRestore(landmarks) {
  const thumb = isExtended(landmarks, 4, 3);
  const index = isExtended(landmarks, 8, 6);
  const middle = isExtended(landmarks, 12, 10);
  const ring = isExtended(landmarks, 16, 14);
  const pinky = isExtended(landmarks, 20, 18);
  return pinky && ring && !index && !middle && !thumb;
}

function resolveHandGesture(mpTop, landmarks) {
  // Geometry-first for the custom gestures. The new four-finger and middle-only
  // poses are checked before the canned classifier so Open_Palm/None cannot
  // swallow them. I-Love-You must be resolved before Rock because both share
  // extended index + pinky fingers.
  if (detectFourFingers(landmarks)) return { name: 'Four_Fingers', confidence: 0.91 };
  if (detectMiddleFinger(landmarks)) return { name: 'Middle_Finger', confidence: 0.92 };
  if (detectThreeFingers(landmarks)) return { name: 'Three_Fingers', confidence: 0.78 };
  if (detectILoveYou(landmarks)) return { name: 'ILoveYou', confidence: 0.82 };
  if (detectRock(landmarks)) return { name: 'Rock', confidence: 0.76 };

  if (mpTop && mpTop.categoryName !== 'None' && mpTop.score > 0.55 && GESTURE_EFFECT_MAP[mpTop.categoryName]) {
    return { name: mpTop.categoryName, confidence: mpTop.score };
  }
  // Only fall back to geometry heuristics when the model found nothing —
  // prevents e.g. a tight Closed_Fist from being misread as a Pinch.
  if (detectOK(landmarks)) return { name: 'OK', confidence: 0.7 };
  if (detectPinch(landmarks)) return { name: 'Pinch', confidence: 0.65 };
  return null;
}

/* ---------------------------- coordinate mapping -------------------------- */

// Computes the rect (in canvas backing-store pixels) that the video's
// object-fit:cover content actually occupies, so landmark coordinates can be
// mapped to exactly where the fingertip appears on screen — not just scaled
// by raw viewport size, which would drift under cropping.
export function computeVideoDisplayRect(video, canvasWidth, canvasHeight) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh || !canvasWidth || !canvasHeight) return null;
  const videoAspect = vw / vh;
  const canvasAspect = canvasWidth / canvasHeight;
  let renderW, renderH, offsetX, offsetY;
  if (videoAspect > canvasAspect) {
    renderH = canvasHeight;
    renderW = canvasHeight * videoAspect;
    offsetX = (canvasWidth - renderW) / 2;
    offsetY = 0;
  } else {
    renderW = canvasWidth;
    renderH = canvasWidth / videoAspect;
    offsetX = 0;
    offsetY = (canvasHeight - renderH) / 2;
  }
  return { renderW, renderH, offsetX, offsetY, canvasWidth, canvasHeight };
}

export function landmarkToScreen(landmark, displayRect, mirrored) {
  const { renderW, renderH, offsetX, offsetY, canvasWidth } = displayRect;
  let x = landmark.x * renderW + offsetX;
  const y = landmark.y * renderH + offsetY;
  if (mirrored) x = canvasWidth - x;
  return { x, y };
}

/* ---------------------------- adaptive smoothing -------------------------- */

// One-Euro style filtering: very stable at rest, but it opens up the cutoff
// automatically when a fingertip moves quickly. This is much less "rubbery"
// than a fixed lerp and avoids the visible lag/jump that is common with 30fps
// hand inference on phones.
const SMOOTHNESS = {
  low:    { minCutoff: 1.70, beta: 0.095 },
  medium: { minCutoff: 1.65, beta: 0.110 },
  high:   { minCutoff: 1.05, beta: 0.080 },
};

function alpha(cutoff, dt){
  return 1 / (1 + 1 / (2 * Math.PI * cutoff * Math.max(dt, 1/120)));
}

class OneEuroScalar {
  constructor(minCutoff=1.05,beta=0.032,dCutoff=1.0){
    this.minCutoff=minCutoff; this.beta=beta; this.dCutoff=dCutoff;
    this.x=null; this.dx=0;
  }
  update(x,dt){
    if(this.x===null){ this.x=x; this.dx=0; return x; }
    const rawDx=(x-this.x)/Math.max(dt,1/120);
    const aD=alpha(this.dCutoff,dt);
    this.dx=this.dx+(rawDx-this.dx)*aD;
    const cutoff=this.minCutoff+this.beta*Math.abs(this.dx);
    const a=alpha(cutoff,dt);
    this.x=this.x+(x-this.x)*a;
    return this.x;
  }
  reset(){this.x=null;this.dx=0;}
}

class PointSmoother {
  constructor(level='medium'){
    this.x=new OneEuroScalar(); this.y=new OneEuroScalar();
    this.deadbandPx=0.45;
    this.lastOut=null;
    this.setLevel(level);
  }
  setLevel(level){
    const p=SMOOTHNESS[level]||SMOOTHNESS.medium;
    for(const f of [this.x,this.y]){ f.minCutoff=p.minCutoff; f.beta=p.beta; }
  }
  update(target,dtMs){
    if(!target)return this.lastOut||{x:this.x.x??0,y:this.y.x??0};
    const dt=Math.min(0.08,Math.max(1/120,dtMs/1000));
    const nx=this.x.update(target.x,dt), ny=this.y.update(target.y,dt);
    if(this.lastOut && Math.hypot(nx-this.lastOut.x,ny-this.lastOut.y)<this.deadbandPx){
      return this.lastOut;
    }
    this.lastOut={x:nx,y:ny};
    return this.lastOut;
  }
  reset(){this.x.reset();this.y.reset();this.lastOut=null;}
}

/* ---------------------------- gesture stabilizer -------------------------- */

class GestureStabilizer {
  constructor(confirmMs) {
    this.confirmMs = confirmMs;
    this.candidate = null;
    this.candidateSince = 0;
    this.confirmed = null;
    this.confirmedSource = null;
    this.justChanged = false;
  }
  update(raw, now) {
    const rawName = raw ? raw.name : null;
    if (rawName !== this.candidate) {
      this.candidate = rawName;
      this.candidateSince = now;
    }
    this.justChanged = false;
    // Committing to a gesture — including switching directly between two
    // named gestures — stays fast at confirmMs, so it still feels snappy.
    // Releasing back to idle needs a much longer, generous hold of "no
    // matching gesture": the corner-forming pose (thumb+index spread) isn't
    // the same shape as any named gesture, so repositioning the frame
    // naturally drifts out of whatever gesture was showing, for as long as
    // the adjustment takes — often well over a second — and that shouldn't
    // kill the effect. A short, symmetric grace (confirmMs) wasn't enough;
    // this makes losing a gesture deliberately much harder than gaining one.
    const releaseMs = Math.max(1200, this.confirmMs * 5);
    const requiredHold = this.candidate === null ? releaseMs : this.confirmMs;
    const heldLongEnough = (now - this.candidateSince) >= requiredHold;
    if (heldLongEnough && this.confirmed !== this.candidate) {
      this.confirmed = this.candidate;
      this.confirmedSource = raw ? raw.sourceHand : null;
      this.justChanged = this.candidate !== null; // only announce real detections, not releases
    }
    return { confirmed: this.confirmed, justChanged: this.justChanged, raw };
  }
}

/* ---------------------------- presence / fade ----------------------------- */

class PresenceTracker {
  constructor(graceMs = 400, fadeMs = 400) {
    this.graceMs = graceMs;
    this.fadeMs = fadeMs;
    this.lastFullTs = -Infinity;
    this.everLocked = false;
  }
  update(hasFullQuad, now) {
    if (hasFullQuad) {
      this.lastFullTs = now;
      const wasLocked = this.everLocked;
      this.everLocked = true;
      return { locked: true, opacity: 1, fading: false, justLocked: !wasLocked };
    }
    if (!this.everLocked) return { locked: false, opacity: 0, fading: false, justLocked: false };
    const sinceLost = now - this.lastFullTs;
    if (sinceLost <= this.graceMs) return { locked: true, opacity: 1, fading: false, justLocked: false };
    const fadeProgress = Math.min(1, (sinceLost - this.graceMs) / this.fadeMs);
    const opacity = 1 - fadeProgress;
    if (opacity <= 0) {
      this.everLocked = false;
      return { locked: false, opacity: 0, fading: false, justLocked: false };
    }
    return { locked: true, opacity, fading: true, justLocked: false };
  }
}

/* -------------------------------------------------------------------------- */

const CORNER_SLOTS_TWO_HAND = [
  { corner: 'TL', side: 'left', landmark: LM.INDEX_TIP },
  { corner: 'TR', side: 'right', landmark: LM.INDEX_TIP },
  { corner: 'BR', side: 'right', landmark: LM.THUMB_TIP },
  { corner: 'BL', side: 'left', landmark: LM.THUMB_TIP },
];
const CORNER_SLOTS_FOUR_FINGER = [
  { corner: 'TL', side: 'left', landmark: LM.INDEX_TIP },
  { corner: 'TR', side: 'right', landmark: LM.INDEX_TIP },
  { corner: 'BR', side: 'right', landmark: LM.MIDDLE_TIP },
  { corner: 'BL', side: 'left', landmark: LM.MIDDLE_TIP },
];

export class HandTracker {
  constructor(videoEl) {
    this.video = videoEl;
    this.recognizer = null;
    this.available = false;
    this.stream = null;

    this.frameMode = 'two-hand'; // 'two-hand' | 'four-finger' | 'custom'
    this.customSlots = CORNER_SLOTS_TWO_HAND;
    this.mirrored = true;

    this.smoothers = [new PointSmoother('medium'), new PointSmoother('medium'), new PointSmoother('medium'), new PointSmoother('medium')];
    this.setSmoothness('medium');
    this.presence = new PresenceTracker(1150, 450);
    this.gestureStabilizer = new GestureStabilizer(250);
    this.shortcutStabilizer = new GestureStabilizer(220);
    this.gestureEffectMap = { ...GESTURE_EFFECT_MAP };

    this.minDetectConf = 0.30;
    this.minPresenceConf = 0.30;
    this.minTrackConf = 0.30;
    this.frameActive = false;
    this.lastAcceptedCorners = null;
    this.jumpFrames = 0;

    this.lastInferenceTs = 0;
    this.performanceMode = 'auto';
    this._baseInferenceIntervalMs = 33;
    this.inferenceIntervalMs = 33; // target ~30fps inference; render/smoothing continues every rAF
    this._inferenceEmaMs = 0;
    this._inferenceSamples = 0;
    this._adaptiveInference = true;
    this.lastInferenceDurationMs = 0;
    this.lastVideoTime = -1;
    this.inferenceInFlight = false;
    this.lastResult = null;
    this.resultSerial = 0;
    this.lastTickTs = performance.now();

    this._fpsWindow = [];
    this._prevSideWrist = { left: null, right: null };
    this.lastValidCorners = null;
    this.lastValidHands = null;
    this.lastValidQuadTs = -Infinity;
    this.lastGoodResultSerial = -1;
    this.resultSerial = 0;
    this.cornerVelocity = Array.from({ length: 4 }, () => ({ x: 0, y: 0 }));
    this.lastVelocityTs = 0;
    this.predictionMaxMs = 1150;
    this.holdState = { gesture: null, since: 0, active: false };
    this.holdThresholdMs = 900;
    this.lastHandDistance = 0;
    this.handDistanceSmooth = 0;
  }

  setSmoothness(level) {
    this.smoothers.forEach((s) => s.setLevel(level));
  }

  setSensitivity(v) {
    this.minDetectConf = v;
    this.minPresenceConf = v;
    this.minTrackConf = v;
    if (this.recognizer && this.recognizer.setOptions) {
      this.recognizer.setOptions({
        minHandDetectionConfidence: v,
        minHandPresenceConfidence: v,
        minTrackingConfidence: v,
      }).catch(() => {});
    }
  }

  setGestureConfirmMs(ms) { this.gestureStabilizer.confirmMs = ms; }
  setPerformanceMode(mode = 'auto') {
    const allowed = ['auto', 'balanced', 'smooth'];
    this.performanceMode = allowed.includes(mode) ? mode : 'auto';
    const cores = Number(navigator.hardwareConcurrency || 4);
    const memory = Number(navigator.deviceMemory || 0);
    const autoBase = (cores <= 4 || (memory && memory <= 3)) ? 45 : 33;
    this._baseInferenceIntervalMs = this.performanceMode === 'balanced' ? 42 : this.performanceMode === 'smooth' ? 33 : autoBase;
    this.inferenceIntervalMs = this._baseInferenceIntervalMs;
    this._inferenceEmaMs = 0;
    this._inferenceSamples = 0;
  }
  setHoldThreshold(ms) { this.holdThresholdMs = Math.max(300, Number(ms) || 900); }
  setGestureEffectMap(map) { this.gestureEffectMap = { ...GESTURE_EFFECT_MAP, ...(map || {}) }; }
  setFrameMode(mode, customSlots) {
    this.frameMode = mode;
    if (mode === 'custom' && customSlots) this.customSlots = customSlots;
  }
  setMirrored(v) { this.mirrored = v; }

  activeSlots() {
    if (this.frameMode === 'four-finger') return CORNER_SLOTS_FOUR_FINGER;
    if (this.frameMode === 'custom') return this.customSlots;
    return CORNER_SLOTS_TWO_HAND;
  }

  async initModel() {
    // Dynamic import (not a static import statement) so MEDIAPIPE_VERSION
    // stays a single source of truth — this project has no build step, so
    // the browser resolves this CDN URL directly at load time.
    const { GestureRecognizer, FilesetResolver } = await import(
      `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}`
    );
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    this.recognizer = await GestureRecognizer.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: this.minDetectConf,
      minHandPresenceConfidence: this.minPresenceConf,
      minTrackingConfidence: this.minTrackConf,
    });
    this.available = true;
  }

  async startCamera({ facingMode = 'user', resolution = 720 } = {}) {
    const heights = { 480: 480, 720: 720, 1080: 1080 };
    const height = heights[resolution] || 720;
    const constraints = {
      audio: false,
      video: {
        facingMode: { ideal: facingMode },
        width: { ideal: Math.round(height * 16 / 9) },
        height: { ideal: height },
      },
    };
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.stream = stream;
    this.video.srcObject = stream;
    await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('Camera timed out starting.')), 8000);
      this.video.onloadedmetadata = () => { clearTimeout(t); resolve(); };
    });
    await this.video.play();
    this.mirrored = facingMode === 'user';
  }

  stopCamera() {
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    this._prevSideWrist = { left: null, right: null };
    this.lastValidCorners = null;
    this.lastValidHands = null;
    this.lastValidQuadTs = -Infinity;
    this.lastGoodResultSerial = -1;
    this.resultSerial = 0;
    this.cornerVelocity = Array.from({ length: 4 }, () => ({ x: 0, y: 0 }));
    this.lastVelocityTs = 0;
    this.predictionMaxMs = 1150;
    this.holdState = { gesture: null, since: 0, active: false };
    this.holdThresholdMs = 900;
    this.lastHandDistance = 0;
    this.handDistanceSmooth = 0;
    this.frameActive = false;
    this.lastAcceptedCorners = null;
    this.jumpFrames = 0;
    this.smoothers.forEach((s) => s.reset());
  }

  /**
   * Advance tracking by one render tick. Safe to call every rAF — the
   * underlying MediaPipe inference is internally throttled (~30fps) while
   * the returned corner positions keep easing every call, which is what
   * gives 60fps-smooth motion from a lower-rate tracking source.
   */
  update(now) {
    const dtMs = now - this.lastTickTs;
    this.lastTickTs = now;

    let hands = [];
    if (this.available && this.video.readyState >= 2 && this.video.videoWidth > 0) {
      // V6's main-thread recognizer is intentionally retained because it is
      // proven to work on Android/Netlify. We throttle inference slightly
      // while continuing to render/smooth the last landmarks every rAF.
      // Never run detection twice for the same decoded video frame.
      const videoTime = this.video.currentTime;
      if (!this.inferenceInFlight &&
          videoTime !== this.lastVideoTime &&
          now - this.lastInferenceTs >= this.inferenceIntervalMs) {
        this.lastInferenceTs = now;
        this.lastVideoTime = videoTime;
        this.inferenceInFlight = true;
        try {
          const inferenceStart = performance.now();
          const result = this.recognizer.recognizeForVideo(this.video, Math.round(now));
          this.lastInferenceDurationMs = performance.now() - inferenceStart;
          this.lastResult = result;
          this.resultSerial++;
          this._trackFps(now);
          if(this._adaptiveInference){
            // Keep inference responsive on fast devices, but back off when a
            // phone is spending too much of the frame budget inside MediaPipe.
            // Rendering/smoothing continues at rAF, so this reduces CPU/GPU
            // pressure without making the tracked quad visibly jump.
            if(this.lastInferenceDurationMs > 24) this.inferenceIntervalMs = 45;
            else if(this.lastInferenceDurationMs > 18) this.inferenceIntervalMs = 38;
            else this.inferenceIntervalMs = 33;
          }
        } catch (err) {
          console.error('[tracking] recognizeForVideo failed', err);
        } finally {
          this.inferenceInFlight = false;
        }
      }
      hands = this._extractHands(this.lastResult);
    }

    const slots = this.activeSlots();
    let rawCorners = this._resolveCorners(slots, hands);
    let hasFullQuad = rawCorners.every(Boolean);

    // Mobile MediaPipe occasionally drops one hand or produces one bad
    // landmark frame even while the user is holding the same pose. Do not
    // make the visual frame disappear immediately. Hold the last valid quad
    // briefly, while still allowing a real loss of the gesture to fade out.
    const HOLD_MS = this.predictionMaxMs;
    if (hasFullQuad) {
      // Update velocity only when MediaPipe has produced a NEW inference.
      // Reusing the same result on animation frames must not create fake
      // velocity or make the predictor chase its own smoothed output.
      if (this.resultSerial !== this.lastGoodResultSerial) {
        if (this.lastValidCorners && this.lastVelocityTs) {
          const dt = Math.max(0.016, Math.min(0.12, (now - this.lastVelocityTs) / 1000));
          for (let i = 0; i < 4; i++) {
            const vx = (rawCorners[i].x - this.lastValidCorners[i].x) / dt;
            const vy = (rawCorners[i].y - this.lastValidCorners[i].y) / dt;
            // Heavily damp velocity so one noisy MediaPipe frame cannot
            // launch the predicted quad across the screen.
            this.cornerVelocity[i].x = this.cornerVelocity[i].x * 0.55 + vx * 0.45;
            this.cornerVelocity[i].y = this.cornerVelocity[i].y * 0.55 + vy * 0.45;
          }
        } else {
          this.cornerVelocity.forEach(v => { v.x = 0; v.y = 0; });
        }
        this.lastVelocityTs = now;
        this.lastGoodResultSerial = this.resultSerial;
      }
      this.lastValidCorners = rawCorners.map(p => ({...p}));
      this.lastValidQuadTs = now;
    } else if (this.lastValidCorners && this.frameActive && now - this.lastValidQuadTs <= HOLD_MS) {
      // Predict through short MediaPipe dropouts. Velocity is clamped and
      // gradually damped so the frame keeps moving naturally without
      // drifting indefinitely when the hands really leave the pose.
      const lostMs = Math.max(0, now - this.lastValidQuadTs);
      const t = Math.min(lostMs, HOLD_MS) / 1000;
      const damping = Math.max(0, 1 - Math.max(0, lostMs - 220) / 930);
      rawCorners = this.lastValidCorners.map((p, i) => ({
        x: p.x + this.cornerVelocity[i].x * t * damping,
        y: p.y + this.cornerVelocity[i].y * t * damping,
      }));
      hasFullQuad = true;
    }

    const smoothedCorners = rawCorners.map((pt, i) => this.smoothers[i].update(pt, dtMs));

    const presenceState = this.presence.update(hasFullQuad, now);
    const gestureRaw = this._resolveFrameGesture(hands);
    const gestureState = this.gestureStabilizer.update(gestureRaw, now);
    const shortcutRaw = this._resolveShortcutGesture(hands);
    const shortcutState = this.shortcutStabilizer.update(shortcutRaw, now);

    // Gesture hold timing is independent of the frame-corner tracker. A held
    // gesture can influence FX without ever moving or overriding the tracked
    // fingertip corners.
    const confirmedGesture = gestureState.confirmed || null;
    if (confirmedGesture !== this.holdState.gesture) {
      this.holdState = { gesture: confirmedGesture, since: confirmedGesture ? now : 0, active: false };
    } else if (confirmedGesture && now - this.holdState.since >= this.holdThresholdMs) {
      this.holdState.active = true;
    }

    // Distance between the two palm centers, normalized by the frame canvas.
    // This is an FX control only; it never changes the four corner positions.
    let handDistance = 0;
    if (hands.length >= 2) {
      const a = hands[0].screenLandmarks[LM.WRIST];
      const b = hands[1].screenLandmarks[LM.WRIST];
      const scale = Math.max(1, Math.min(this._canvasWidth || this.video.videoWidth || 1, this._canvasHeight || this.video.videoHeight || 1));
      handDistance = Math.min(1, Math.max(0, Math.hypot(a.x-b.x, a.y-b.y) / (scale * 1.15)));
    }
    this.handDistanceSmooth += (handDistance - this.handDistanceSmooth) * 0.18;
    this.lastHandDistance = this.handDistanceSmooth;

    return {
      available: this.available,
      handsDetected: hands.length,
      corners: presenceState.locked ? smoothedCorners : null,
      opacity: presenceState.opacity,
      fading: presenceState.fading,
      justLocked: presenceState.justLocked,
      gesture: {
        raw: gestureRaw,
        confirmed: gestureState.confirmed,
        justChanged: gestureState.justChanged,
        effect: gestureState.confirmed ? this.gestureEffectMap[gestureState.confirmed] : null,
      },
      shortcut: {
        raw: shortcutRaw,
        confirmed: shortcutState.confirmed,
        justChanged: shortcutState.justChanged,
      },
      hold: {
        gesture: this.holdState.gesture,
        durationMs: this.holdState.gesture ? Math.max(0, now - this.holdState.since) : 0,
        active: this.holdState.active,
      },
      handDistance: this.handDistanceSmooth,
      hands,
      fps: this._fps || 0,
    };
  }

  _trackFps(now) {
    this._fpsWindow.push(now);
    while (this._fpsWindow.length && now - this._fpsWindow[0] > 1000) this._fpsWindow.shift();
    this._fps = this._fpsWindow.length;
  }

  _extractHands(result) {
    if (!result || !result.landmarks || result.landmarks.length === 0) return [];
    const cw = this._canvasWidth || this.video.videoWidth;
    const ch = this._canvasHeight || this.video.videoHeight;
    const displayRect = computeVideoDisplayRect(this.video, cw, ch);
    if (!displayRect) return [];

    const hands = result.landmarks.map((landmarks, i) => {
      const screenLandmarks = landmarks.map((lm) => landmarkToScreen(lm, displayRect, this.mirrored));
      const topGesture = (result.gestures && result.gestures[i] && result.gestures[i][0]) || null;
      return {
        rawLandmarks: landmarks,
        screenLandmarks,
        wristX: screenLandmarks[LM.WRIST].x,
        topGesture,
        presenceScore: (result.handedness && result.handedness[i] && result.handedness[i][0]) ? result.handedness[i][0].score : 1,
      };
    });

    // Stable side assignment. Sorting purely by x can swap the two hands
    // during a quick crossing/reposition. Prefer the assignment that is
    // closest to the previous frame; fall back to on-screen x only at lock-on.
    if (hands.length === 2) {
      const a=hands[0], b=hands[1];
      const pl=this._prevSideWrist.left, pr=this._prevSideWrist.right;
      let left=a, right=b;
      if(pl && pr){
        const direct=Math.hypot(a.wristX-pl.x,a.screenLandmarks[LM.WRIST].y-pl.y)+Math.hypot(b.wristX-pr.x,b.screenLandmarks[LM.WRIST].y-pr.y);
        const swap=Math.hypot(b.wristX-pl.x,b.screenLandmarks[LM.WRIST].y-pl.y)+Math.hypot(a.wristX-pr.x,a.screenLandmarks[LM.WRIST].y-pr.y);
        if(swap<direct){left=b;right=a;}
      }else if(a.wristX>b.wristX){ left=b; right=a; }
      left.side='left'; right.side='right';
      this._prevSideWrist.left={x:left.wristX,y:left.screenLandmarks[LM.WRIST].y};
      this._prevSideWrist.right={x:right.wristX,y:right.screenLandmarks[LM.WRIST].y};
      return [left,right];
    }
    hands.forEach(h=>h.side=null);
    return hands;
  }

  setCanvasSize(w, h) { this._canvasWidth = w; this._canvasHeight = h; }

  _resolveCorners(slots, hands) {
    if (!hands || hands.length < 2) return [null,null,null,null];

    // The frame gesture is specifically two open L-shapes: each hand must
    // have a separated thumb and index. Hysteresis keeps a locked frame alive
    // while the fingers rotate/reposition slightly.
    const needed = this.frameActive ? 0.16 : 0.48;
    for (const hand of hands) {
      const lm = hand.rawLandmarks;
      const span = Math.hypot(lm[LM.WRIST].x-lm[9].x, lm[LM.WRIST].y-lm[9].y) || 0.001;
      const spread = Math.hypot(lm[LM.THUMB_TIP].x-lm[LM.INDEX_TIP].x, lm[LM.THUMB_TIP].y-lm[LM.INDEX_TIP].y) / span;
      if (spread < needed) return [null,null,null,null];
    }

    const ordered = slots.map((slot) => {
      const hand = hands.find((h) => h.side === slot.side);
      return hand ? hand.screenLandmarks[slot.landmark] : null;
    });
    if (ordered.some(p => !p)) return [null,null,null,null];

    // Reject degenerate/bow-tie frames before smoothing. This prevents a
    // temporary landmark swap from dragging the frame across the screen.
    const cx=ordered.reduce((s,p)=>s+p.x,0)/4;
    const cy=ordered.reduce((s,p)=>s+p.y,0)/4;
    const hull=[...ordered].sort((a,b)=>Math.atan2(a.y-cy,a.x-cx)-Math.atan2(b.y-cy,b.x-cx));
    let area=0;
    for(let i=0;i<4;i++){const a=hull[i],b=hull[(i+1)%4];area+=a.x*b.y-b.x*a.y;}
    area=Math.abs(area/2);
    const canvasArea=Math.max(1,(this._canvasWidth||this.video.videoWidth)*(this._canvasHeight||this.video.videoHeight));
    if(area < canvasArea*(this.frameActive?0.00045:0.0025)) return [null,null,null,null];

    // Teleport rejection. A single bad MediaPipe frame should not fling a
    // corner across the screen; require two consecutive far jumps instead.
    if(this.lastAcceptedCorners){
      const diag=Math.max(1,Math.hypot(this._canvasWidth||1,this._canvasHeight||1));
      const maxJump=diag*0.22;
      const jump=ordered.some((p,i)=>Math.hypot(p.x-this.lastAcceptedCorners[i].x,p.y-this.lastAcceptedCorners[i].y)>maxJump);
      if(jump){
        this.jumpFrames++;
        if(this.jumpFrames<2) return [null,null,null,null];
      }
    }
    this.jumpFrames=0;
    this.lastAcceptedCorners=ordered.map(p=>({...p}));
    this.frameActive=true;
    return ordered;
  }

  _resolveShortcutGesture(hands) {
    let best = null;
    for (const h of hands) {
      const lm = h.rawLandmarks;
      let name = null;
      if (detectPinkyRingRestore(lm)) name = 'Pinky_Ring_Restore';
      else if (detectPinkyShortcut(lm)) name = 'Pinky_Clear';
      if (name) {
        const confidence = name === 'Pinky_Ring_Restore' ? 0.90 : 0.88;
        if (!best || confidence > best.confidence) best = { name, confidence, sourceHand: h.side };
      }
    }
    return best;
  }

  _resolveFrameGesture(hands) {
    let best = null;
    for (const h of hands) {
      // Pinky and Pinky+Ring are dedicated display shortcuts. They must not
      // also be interpreted as Pinch/Zoom (or another FX gesture) in the same
      // frame, otherwise Clear Display can accidentally switch the effect.
      if (detectPinkyRingRestore(h.rawLandmarks) || detectPinkyShortcut(h.rawLandmarks)) continue;
      const g = resolveHandGesture(h.topGesture, h.rawLandmarks);
      if (g && (!best || g.confidence > best.confidence)) {
        best = { name: g.name, confidence: g.confidence, sourceHand: h.side };
      }
    }
    return best;
  }
}
