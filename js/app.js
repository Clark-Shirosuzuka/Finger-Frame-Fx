// js/app.js
import { HandTracker, GESTURE_EFFECT_MAP, GESTURE_DISPLAY, computeVideoDisplayRect } from './tracking.js';
import { EffectRenderer, EFFECT_NAMES } from './effects.js';
import { MediaSource } from './media.js';
import { Capture } from './recorder.js';

const $ = (sel) => document.querySelector(sel);
const on = (el, ev, fn) => el && el.addEventListener(ev, fn);

const EFFECT_DISPLAY = { neon: 'Neon', scan: 'Scan', vibrant: 'Vibrant', glitch: 'Glitch', glow: 'Glow', hologram: 'Hologram', chroma: 'Chroma', zoom: 'Zoom', portal: 'Portal', ripple: 'Ripple', thermal: 'Thermal', prism: 'Prism', invert: 'Invert', glass: 'Glass', vhs: 'VHS', pixel: 'Pixel', mirror: 'Mirror', kaleidoscope: 'Kaleidoscope', liquid: 'Ink Flow', heat: 'Solarize', duotone: 'Duotone', sketch: 'Sketch', bloom: 'Spark Field', lens: 'Fisheye', feedback: 'RGB Ghost', monochrome: 'Posterize' };
const EFFECT_ICON = { neon: '\u{1F539}', scan: '\u{1F590}', vibrant: '\u270C\uFE0F', glitch: '\u270A', glow: '\u{1F44D}', hologram: '\u261D\uFE0F', chroma: '\u{1F91F}', zoom: '\u{1F90F}', portal: '\u{1F44C}', ripple: '\u{1F300}', thermal: '\u{1F525}', prism: '\u{1F52E}', invert: '\u25D0', glass: '\u{1F9CA}', vhs: '\u{1F4FC}', pixel: '\u{1F4A0}', mirror: '\u{1FA9E}', kaleidoscope: '\u{1F300}', liquid: '\u{1F58B}\uFE0F', heat: '\u2600\uFE0F', duotone: '\u{1F3A8}', sketch: '\u270F\uFE0F', bloom: '\u2728', lens: '\u{1F3A5}', feedback: '\u{1F465}', monochrome: '\u25A3' };
const EFFECT_SWATCH = {
  neon: 'linear-gradient(135deg,#43eaff,#ff3ec9)', scan: 'linear-gradient(135deg,#43eaff,#0a2a33)',
  vibrant: 'linear-gradient(135deg,#ff3ec9,#ffcf5c)', glitch: 'linear-gradient(135deg,#ff3ec9,#43eaff)',
  glow: 'linear-gradient(135deg,#55ffb8,#43eaff)', hologram: 'linear-gradient(135deg,#43eaff,#0a2a33)',
  chroma: 'linear-gradient(135deg,#ff3ec9,#43eaff)', zoom: 'linear-gradient(135deg,#f4f5fa,#43eaff)',
  portal: 'radial-gradient(circle,#43eaff,#0a0a12)',
  ripple: 'linear-gradient(135deg,#00d9ff,#6b4cff)', thermal: 'linear-gradient(135deg,#1200ff,#32ff72,#ffe600,#ff0018)',
  prism: 'linear-gradient(135deg,#ff3ec9,#43eaff,#ffe95c)', invert: 'linear-gradient(135deg,#f4f5fa,#161622)',
  glass: 'linear-gradient(135deg,#e9ffff,#6fe8ff,#ffffff)', vhs: 'linear-gradient(135deg,#ff4f7b,#43eaff,#b6ff7a)',
  pixel: 'linear-gradient(135deg,#111827,#7c3aed,#43eaff)', mirror: 'linear-gradient(135deg,#e8ffff,#5d7cff)', kaleidoscope: 'conic-gradient(from 45deg,#43eaff,#ff3ec9,#ffe95c,#43eaff)', liquid: 'linear-gradient(135deg,#101010,#e7e7e7,#43eaff)', heat: 'linear-gradient(135deg,#ffb000,#ff6a00,#43eaff)', duotone: 'linear-gradient(135deg,#43eaff,#7c4dff,#ff3ec9)', sketch: 'linear-gradient(135deg,#f4f5fa,#8fa0ad)', bloom: 'radial-gradient(circle,#fff,#ffe95c,#43eaff)', lens: 'radial-gradient(circle,#43eaff,#7c4dff,#111827)', feedback: 'linear-gradient(135deg,#ff3ec9,#43eaff,#ffe95c)', monochrome: 'linear-gradient(135deg,#ff3ec9,#ffe95c,#43eaff)',
};
const FINGER_OPTIONS = [
  { label: 'L Thumb', side: 'left', landmark: 4 }, { label: 'L Index', side: 'left', landmark: 8 },
  { label: 'L Middle', side: 'left', landmark: 12 }, { label: 'L Ring', side: 'left', landmark: 16 },
  { label: 'L Pinky', side: 'left', landmark: 20 }, { label: 'R Thumb', side: 'right', landmark: 4 },
  { label: 'R Index', side: 'right', landmark: 8 }, { label: 'R Middle', side: 'right', landmark: 12 },
  { label: 'R Ring', side: 'right', landmark: 16 }, { label: 'R Pinky', side: 'right', landmark: 20 },
];
const DEFAULT_CUSTOM = [
  { corner: 'TL', side: 'left', landmark: 8 }, { corner: 'TR', side: 'right', landmark: 8 },
  { corner: 'BR', side: 'right', landmark: 4 }, { corner: 'BL', side: 'left', landmark: 4 },
];
const BORDER_COLORS = { white: '#f4f5fa', cyan: '#43eaff', magenta: '#ff3ec9', green: '#55ffb8', none: null };

/* ------------------------------- DOM refs --------------------------------- */
const appEl = $('#app');
const videoEl = $('#camera-video');
const effectCanvasEl = $('#effect-canvas');
const debugCanvasEl = $('#debug-canvas');
const compositorCanvasEl = $('#compositor-canvas');
const statusPill = $('#status-pill');
const statusText = $('#status-text');
const gestureToast = $('#gesture-toast');
const gestureIcon = $('#gesture-icon');
const gestureName = $('#gesture-name');
const gestureEffectEl = $('#gesture-effect');
const recIndicator = $('#rec-indicator');
const recTimeEl = $('#rec-time');
const debugPanel = $('#debug-panel');
const mediaInput = $('#media-input');
const saveToast = $('#save-toast');
const saveToastText = $('#save-toast-text');
const saveToastLink = $('#save-toast-link');
const cleanFxIndicator = $('#clean-fx-indicator');
const cleanFxIndicatorIcon = $('#clean-fx-indicator-icon');
const cleanFxIndicatorLabel = $('#clean-fx-indicator-label');
const cleanFxIndicatorEffect = $('#clean-fx-indicator-effect');
const cleanFxIndicatorPulse = $('#clean-fx-indicator-pulse');

/* ------------------------------- state ------------------------------------ */
const DEFAULT_SETTINGS = {
  smoothness: 'medium', sensitivity: 0.5, showPoints: true, showBorder: true, borderColor: 'white',
  frameMode: 'two-hand', customSlots: DEFAULT_CUSTOM,
  intensity: 0.78, glow: 0.72, glitch: 0.62, rgbSplit: 0.58, scanline: 0.62, motionReactivity: 0.7, trailAmount: 0.55, trailDuration: 0.32,
  gestureOn: true, confirmMs: 250,
  facingMode: 'user', resolution: 480, mirror: true,
  fitMode: 'cover', controlMode: 'gesture', manualEffect: 'neon', transitionStyle: 'morph',
  cleanMode: false, debugOn: false, captureTimer: 0, gestureMap: null, gestureProfiles: null,
  impactEnabled: true, impactThreshold: 0.78, echoEnabled: true, echoCount: 3, gestureShortcuts: false,
  distanceFx: true, distanceSensitivity: 0.65, holdFx: true, holdThreshold: 900, holdBoost: 0.35, twoHandControl: 'fx', pinchPulse: true, pinchStrength: 0.35, gestureCombo: true, gestureComboSensitivity: 0.78, performanceMode: 'auto',
};

function loadSettings() {
  try {
    const raw = localStorage.getItem('fff_settings');
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch (err) { console.warn('[app] could not load saved settings', err); }
  return { ...DEFAULT_SETTINGS };
}
function saveSettings() {
  try { localStorage.setItem('fff_settings', JSON.stringify(settings)); } catch (err) { /* private mode etc — non-fatal */ }
}

/* V7.25.1: reset settings in-place — never reload the app or camera. */
function cloneDefaultSettings() {
  return {
    ...DEFAULT_SETTINGS,
    customSlots: DEFAULT_CUSTOM.map(s => ({ ...s })),
    gestureMap: { ...GESTURE_EFFECT_MAP },
    gestureProfiles: {},
  };
}

function syncAllSettingsUI() {
  const segmentedMap = [
    ['#set-smoothness', 'smoothness'], ['#set-performance', 'performanceMode'], ['#set-border-color', 'borderColor'],
    ['#set-frame-mode', 'frameMode'], ['#set-facing', 'facingMode'], ['#set-resolution', 'resolution'], ['#fit-mode-row', 'fitMode']
  ];
  segmentedMap.forEach(([id,key]) => document.querySelectorAll(`${id} .seg-btn`).forEach(b => b.classList.toggle('active', b.dataset.val === String(settings[key]))));
  const rangeMap = {
    '#set-sensitivity':'sensitivity','#set-intensity':'intensity','#set-glow':'glow','#set-glitch':'glitch','#set-rgbsplit':'rgbSplit',
    '#set-scanline':'scanline','#set-motion':'motionReactivity','#set-trail-amount':'trailAmount','#set-trail-duration':'trailDuration',
    '#set-impact-threshold':'impactThreshold','#set-echo-count':'echoCount','#set-distance-sensitivity':'distanceSensitivity',
    '#set-hold-threshold':'holdThreshold','#set-hold-boost':'holdBoost','#set-pinch-strength':'pinchStrength',
    '#set-gesture-combo-sensitivity':'gestureComboSensitivity','#set-confirm':'confirmMs','#set-capture-timer':'captureTimer'
  };
  Object.entries(rangeMap).forEach(([id,key]) => { const el=$(id); if(el) el.value=settings[key]; });
  const toggleMap = {
    '#set-points':'showPoints','#set-border':'showBorder','#set-gesture-on':'gestureOn','#set-impact':'impactEnabled','#set-echo':'echoEnabled',
    '#set-gesture-shortcuts':'gestureShortcuts','#set-distance-fx':'distanceFx','#set-hold-fx':'holdFx','#set-pinch-pulse':'pinchPulse','#set-gesture-combo':'gestureCombo','#set-mirror':'mirror'
  };
  Object.entries(toggleMap).forEach(([id,key]) => { const el=$(id); if(el) el.checked=!!settings[key]; });
  $('#hold-threshold-label').textContent = `${(settings.holdThreshold || 900)/1000}s`;
  $('#capture-timer-label').textContent = `${Math.round(settings.captureTimer || 0)}s`;
  $('#custom-corner-row').classList.toggle('hidden', settings.frameMode !== 'custom');
  document.querySelectorAll('#two-hand-control [data-twohand]').forEach(b=>b.classList.toggle('active',b.dataset.twohand===settings.twoHandControl));
  syncDefaultTransitionPicker();
  syncControlModeUI();
  $('#clean-btn')?.classList.toggle('active', !!settings.cleanMode);
  $('#debug-btn')?.classList.toggle('active', !!settings.debugOn);
  debugPanel?.classList.toggle('hidden', !settings.debugOn);
  $('#clean-btn')?.classList.toggle('active', !!settings.cleanMode);
}

function resetSettingsInPlace() {
  const defaults = cloneDefaultSettings();
  Object.keys(settings).forEach(k => delete settings[k]);
  Object.assign(settings, defaults);
  saveSettings();

  tracker.setSmoothness(settings.smoothness);
  tracker.setSensitivity(settings.sensitivity);
  tracker.setGestureConfirmMs(settings.confirmMs);
  tracker.setHoldThreshold(settings.holdThreshold);
  tracker.setFrameMode(settings.frameMode, settings.customSlots);
  tracker.setMirrored(settings.mirror);
  tracker.setPerformanceMode(settings.performanceMode);
  media.setFitMode(settings.fitMode);
  videoEl.classList.toggle('unmirrored', !settings.mirror);
  if (capture) capture.setMirrored(settings.mirror);

  setDisplayCleared(false);
  if (settings.debugOn === false) debugPanel?.classList.add('hidden');
  state.activeGesture = null;
  state.zoomAmount = 0;
  state.gestureComboUntil = 0;
  state.pinchPulseUntil = 0;

  if (renderer) {
    renderer.setTransitionStyle(settings.transitionStyle);
    renderer.setEffect(settings.manualEffect);
    applyEffectParamsToRenderer();
  }
  buildGestureList();
  buildCustomCornerPickers();
  syncAllSettingsUI();
  syncFxGridUI();
}

function openResetDialog() {
  const dialog = $('#reset-settings-dialog');
  if (!dialog) return;
  dialog.classList.remove('hidden');
  dialog.setAttribute('aria-hidden','false');
  document.body.classList.add('reset-dialog-open');
  requestAnimationFrame(() => $('#reset-cancel-btn')?.focus());
}
function closeResetDialog() {
  const dialog = $('#reset-settings-dialog');
  if (!dialog) return;
  dialog.classList.add('hidden');
  dialog.setAttribute('aria-hidden','true');
  document.body.classList.remove('reset-dialog-open');
}

on($('#reset-settings-btn'), 'click', (ev) => { ev.preventDefault(); openResetDialog(); });
on($('#reset-cancel-btn'), 'click', closeResetDialog);
on($('#reset-dialog-backdrop'), 'click', closeResetDialog);
on($('#reset-confirm-btn'), 'click', () => { resetSettingsInPlace(); closeResetDialog(); });
on(document, 'keydown', (ev) => { if (ev.key === 'Escape' && !$('#reset-settings-dialog')?.classList.contains('hidden')) closeResetDialog(); });

const settings = loadSettings();
if (!settings.gestureMap) settings.gestureMap = { ...GESTURE_EFFECT_MAP };
if (!settings.gestureProfiles) settings.gestureProfiles = {};
const DEFAULT_GESTURE_PROFILE = { intensity: 0.78, speed: 1.0, transition: 'morph', motion: 0.7, trail: 0.55, trailDuration: 0.32, transitionMs: 420 };
const TRANSITION_NAMES = { fade:'Fade', morph:'Morph', glitch:'Glitch', flash:'Flash', swipe:'Swipe' };
function getGestureProfile(g) {
  const p = settings.gestureProfiles[g];
  return { ...DEFAULT_GESTURE_PROFILE, ...(p || {}) };
}
function setGestureProfile(g, patch) {
  settings.gestureProfiles[g] = { ...getGestureProfile(g), ...patch };
  saveSettings();
}
const state = {
  cameraStarted: false,
  trackingAvailable: false,
  testMode: false,
  zoomAmount: 0,
  lockedFlashUntil: 0,
  lastToastAt: 0,
  recording: false,
  recordStartedAt: 0,
  activeGesture: null,
  motion: { speed: 0, vx: 0, vy: 0, rotationSpeed: 0, rotation: 0 },
  motionPrev: null,
  pinchPulseUntil: 0,
  gestureComboUntil: 0,
  gestureComboArmed: true,
};

/* ------------------------------- modules ----------------------------------- */
let renderer = null;
let rendererOk = false;
const media = new MediaSource();
const tracker = new HandTracker(videoEl);
tracker.setGestureEffectMap(settings.gestureMap);
tracker.setHoldThreshold(settings.holdThreshold || 900);
let capture = null;

function safe(label, fn) {
  try { fn(); return true; } catch (err) { console.error(`[app] ${label} failed:`, err); return false; }
}

/* ------------------------------- sheets / tabs ----------------------------- */
const sheets = { fx: $('#fx-sheet'), media: $('#media-sheet'), gesture: $('#gesture-sheet'), settings: $('#settings-sheet') };
const sheetScrim = $('#sheet-scrim');
function closeSheets() {
  Object.values(sheets).forEach((el) => el.classList.add('hidden'));
  $('#settings-btn').classList.remove('active');
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
  sheetScrim.classList.remove('visible');
}
function openSheet(name) {
  const isOpen = !sheets[name].classList.contains('hidden');
  closeSheets();
  if (isOpen) return; // tap-again-to-close
  sheets[name].classList.remove('hidden');
  if (name === 'settings') $('#settings-btn').classList.add('active');
  const tabBtn = document.querySelector(`.tab-btn[data-tab="${name}"]`);
  if (tabBtn) tabBtn.classList.add('active');
  sheetScrim.classList.add('visible');
}
document.querySelectorAll('.tab-btn').forEach((btn) => on(btn, 'click', () => openSheet(btn.dataset.tab)));
on($('#settings-btn'), 'click', () => openSheet('settings'));
on(sheetScrim, 'click', closeSheets); // tap outside the open sheet to dismiss it

/* V7.26 tutorial / guide */
const guideOverlay = $('#guide-overlay');
function openGuide() {
  if (!guideOverlay) return;
  closeSheets();
  guideOverlay.classList.remove('hidden');
  guideOverlay.setAttribute('aria-hidden','false');
  document.body.classList.add('guide-open');
  requestAnimationFrame(() => $('#guide-close-btn')?.focus());
}
function closeGuide() {
  if (!guideOverlay) return;
  guideOverlay.classList.add('hidden');
  guideOverlay.setAttribute('aria-hidden','true');
  document.body.classList.remove('guide-open');
}
on($('#help-btn'), 'click', openGuide);
on($('#open-guide-btn'), 'click', openGuide);
on($('#guide-close-btn'), 'click', closeGuide);
on($('#guide-done-btn'), 'click', closeGuide);
on($('#guide-backdrop'), 'click', closeGuide);
on(document, 'keydown', (ev) => { if (ev.key === 'Escape' && guideOverlay && !guideOverlay.classList.contains('hidden')) closeGuide(); });

/* ------------------------------- FX grid + gesture list -------------------- */
function buildFxGrid() {
  const grid = $('#fx-grid');
  grid.innerHTML = '';
  EFFECT_NAMES.forEach((name) => {
    const card = document.createElement('button');
    card.className = 'fx-card';
    card.dataset.effect = name;
    card.innerHTML = `<span class="fx-swatch" style="background:${EFFECT_SWATCH[name]}"></span>${EFFECT_ICON[name]} ${EFFECT_DISPLAY[name]}`;
    on(card, 'click', () => {
      const previousEffect = settings.manualEffect;
      settings.manualEffect = name;
      settings.controlMode = 'manual';
      saveSettings();
      if (previousEffect !== name) showCleanFxIndicator(null, name, 'EFFECT CHANGED');
      syncControlModeUI();
      syncFxGridUI();
    });
    grid.appendChild(card);
  });
  syncFxGridUI();
}
function syncFxGridUI() {
  document.querySelectorAll('.fx-card').forEach((c) => c.classList.toggle('active', c.dataset.effect === (renderer ? renderer.currentEffect : settings.manualEffect)));
}
function repairGestureMap() {
  const used = new Set();
  const defaults = { ...GESTURE_EFFECT_MAP };
  const all = Object.keys(GESTURE_DISPLAY);
  // Keep the first valid assignment for each effect; replace legacy duplicates
  // with an unused effect so the editor always starts in a one-to-one state.
  for (const g of all) {
    const candidate = settings.gestureMap[g] || defaults[g] || 'neon';
    if (EFFECT_NAMES.includes(candidate) && !used.has(candidate)) {
      settings.gestureMap[g] = candidate;
      used.add(candidate);
      continue;
    }
    const replacement = EFFECT_NAMES.find(fx => !used.has(fx)) || defaults[g] || 'neon';
    settings.gestureMap[g] = replacement;
    used.add(replacement);
  }
}

function positionGestureMenu(menu, anchor, kind='effect') {
  const r = anchor.getBoundingClientRect();
  const gap = 7;
  const width = kind === 'transition'
    ? Math.min(220, Math.max(188, window.innerWidth - 24))
    : Math.min(228, Math.max(190, window.innerWidth - 24));
  const maxH = Math.min(kind === 'transition' ? 300 : 330, Math.max(170, window.innerHeight - 24));
  menu.style.width = `${width}px`;
  menu.style.maxHeight = `${maxH}px`;
  menu.classList.add('open');
  const mh = Math.min(menu.scrollHeight || maxH, maxH);
  let left = r.right - width;
  left = Math.max(12, Math.min(left, window.innerWidth - width - 12));
  let top = r.bottom + gap;
  if (top + mh > window.innerHeight - 12 && r.top - gap - mh >= 12) top = r.top - gap - mh;
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;
}

function closeGestureMenus() {
  document.querySelectorAll('.gi-select-wrap.open,.gi-transition-wrap.open').forEach((el) => {
    el.classList.remove('open');
    const btn = el.querySelector('.gesture-effect-select,.gi-transition-button');
    if (btn) btn.setAttribute('aria-expanded', 'false');
  });
  document.querySelectorAll('.gesture-effect-menu.open,.gesture-transition-menu.open').forEach((el) => el.classList.remove('open'));
}

function repositionOpenGesturePopup() {
  const pairs = [
    ['.gi-select-wrap.open', '.gesture-effect-menu.open', '.gesture-effect-select', 'effect'],
    ['.gi-transition-wrap.open', '.gesture-transition-menu.open', '.gi-transition-button', 'transition']
  ];
  for (const [wrapSel, menuSel, btnSel, kind] of pairs) {
    const wrap = document.querySelector(wrapSel);
    const menu = document.querySelector(menuSel);
    const button = wrap?.querySelector(btnSel);
    if (menu && button) positionGestureMenu(menu, button, kind);
  }
}

window.addEventListener('resize', repositionOpenGesturePopup, { passive: true });
window.addEventListener('scroll', repositionOpenGesturePopup, { passive: true, capture: true });

function buildGestureList() {
  const list = $('#gesture-list');
  document.querySelectorAll('.gesture-effect-menu[data-portal="gesture-menu"],.gesture-transition-menu[data-portal="gesture-transition-menu"]').forEach((el) => el.remove());
  list.innerHTML = '';
  repairGestureMap();
  saveSettings();

  const entries = Object.entries(GESTURE_DISPLAY);
  entries.forEach(([g, d], index) => {
    const effect = settings.gestureMap[g];
    const row = document.createElement('div');
    row.className = 'gesture-row-item';
    row.dataset.gesture = g;

    const indexBadge = document.createElement('span');
    indexBadge.className = 'gi-index';
    indexBadge.textContent = String(index + 1).padStart(2, '0');

    const iconWrap = document.createElement('div');
    iconWrap.className = 'gi-icon-wrap';
    const icon = document.createElement('span');
    icon.className = 'gi-icon';
    icon.textContent = d.icon;
    iconWrap.appendChild(icon);

    const info = document.createElement('div');
    info.className = 'gi-info';
    const name = document.createElement('span');
    name.className = 'gi-name';
    name.textContent = d.label;
    const assigned = document.createElement('span');
    assigned.className = 'gi-assigned';
    assigned.textContent = `${EFFECT_ICON[effect]} ${EFFECT_DISPLAY[effect]} FX`;
    info.append(name, assigned);

    const selectWrap = document.createElement('div');
    selectWrap.className = 'gi-select-wrap';

    const selectButton = document.createElement('button');
    selectButton.type = 'button';
    selectButton.className = 'gesture-effect-select';
    selectButton.setAttribute('aria-haspopup', 'listbox');
    selectButton.setAttribute('aria-expanded', 'false');
    selectButton.innerHTML = `<span class="ges-current-icon">${EFFECT_ICON[effect]}</span><span class="ges-current-label">${EFFECT_DISPLAY[effect]}</span><span class="ges-chevron">⌄</span>`;

    const menu = document.createElement('div');
    menu.className = 'gesture-effect-menu';
    menu.setAttribute('role', 'listbox');
    menu.dataset.portal = 'gesture-menu';
    // Portal the picker to <body> so it cannot be clipped by the scrollable
    // Gesture sheet. It is positioned against the trigger button when opened.
    document.body.appendChild(menu);
    EFFECT_NAMES.forEach((fx) => {
      const usedElsewhere = Object.entries(settings.gestureMap).some(([other, assignedFx]) => other !== g && assignedFx === fx);
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'gesture-effect-option' + (fx === effect ? ' selected' : '') + (usedElsewhere ? ' unavailable' : '');
      option.disabled = usedElsewhere;
      option.setAttribute('role', 'option');
      option.innerHTML = `<span class="ges-option-icon">${EFFECT_ICON[fx]}</span><span class="ges-option-name">${EFFECT_DISPLAY[fx]}</span>${usedElsewhere ? '<span class="ges-option-lock">USED</span>' : (fx === effect ? '<span class="ges-option-check">✓</span>' : '')}`;
      on(option, 'click', () => {
        if (usedElsewhere) return;
        settings.gestureMap[g] = fx;
        tracker.setGestureEffectMap(settings.gestureMap);
        saveSettings();
        buildGestureList();
        if (frameState.gesture.confirmed === g && settings.controlMode === 'gesture') renderer.setEffect(fx, getGestureProfile(g).transition || 'morph');
        showGestureToast(g);
      });
      menu.appendChild(option);
    });

    on(selectButton, 'click', (ev) => {
      ev.stopPropagation();
      const wasOpen = selectWrap.classList.contains('open');
      document.querySelectorAll('.gi-select-wrap.open').forEach((el) => el.classList.remove('open'));
      document.querySelectorAll('.gesture-effect-menu.open').forEach((el) => el.classList.remove('open'));
      if (!wasOpen) {
        selectWrap.classList.add('open');
        selectButton.setAttribute('aria-expanded', 'true');
        positionGestureMenu(menu, selectButton, 'effect');
        menu.classList.add('open');
      }
    });
    selectWrap.append(selectButton);

    const controls = document.createElement('div');
    controls.className = 'gi-controls';
    const profile = getGestureProfile(g);

    const intensityWrap = document.createElement('label');
    intensityWrap.className = 'gi-control';
    intensityWrap.innerHTML = `<span><b>Intensity</b><em>${Math.round(profile.intensity * 100)}%</em></span>`;
    const intensity = document.createElement('input');
    intensity.type = 'range'; intensity.min = '0'; intensity.max = '1'; intensity.step = '0.01'; intensity.value = profile.intensity;
    intensity.setAttribute('aria-label', `${d.label} effect intensity`);
    on(intensity, 'input', () => {
      const v = parseFloat(intensity.value);
      intensityWrap.querySelector('em').textContent = `${Math.round(v * 100)}%`;
      setGestureProfile(g, { intensity: v });
      if (frameState.gesture.confirmed === g && settings.controlMode === 'gesture') applyEffectParamsToRenderer();
    });
    intensityWrap.appendChild(intensity);

    const speedWrap = document.createElement('label');
    speedWrap.className = 'gi-control';
    speedWrap.innerHTML = `<span><b>Speed</b><em>${profile.speed.toFixed(1)}×</em></span>`;
    const speed = document.createElement('input');
    speed.type = 'range'; speed.min = '0.25'; speed.max = '2.5'; speed.step = '0.05'; speed.value = profile.speed;
    speed.setAttribute('aria-label', `${d.label} effect speed`);
    on(speed, 'input', () => {
      const v = parseFloat(speed.value);
      speedWrap.querySelector('em').textContent = `${v.toFixed(1)}×`;
      setGestureProfile(g, { speed: v });
      if (frameState.gesture.confirmed === g && settings.controlMode === 'gesture') applyEffectParamsToRenderer();
    });
    speedWrap.appendChild(speed);

    const transitionWrap = document.createElement('div');
    transitionWrap.className = 'gi-control gi-transition-control gi-transition-wrap';
    transitionWrap.innerHTML = `<span><b>Transition</b></span>`;

    const transitionButton = document.createElement('button');
    transitionButton.type = 'button';
    transitionButton.className = 'gi-transition-button';
    transitionButton.setAttribute('aria-haspopup', 'listbox');
    transitionButton.setAttribute('aria-expanded', 'false');
    transitionButton.innerHTML = `<span class="gi-transition-current-icon">✦</span><span class="gi-transition-current-label">${TRANSITION_NAMES[profile.transition] || 'Morph'}</span><span class="gi-transition-chevron">⌄</span>`;

    const transitionMenu = document.createElement('div');
    transitionMenu.className = 'gesture-transition-menu';
    transitionMenu.setAttribute('role', 'listbox');
    transitionMenu.dataset.portal = 'gesture-transition-menu';
    document.body.appendChild(transitionMenu);

    Object.entries(TRANSITION_NAMES).forEach(([key,label]) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'gesture-transition-option' + (key === profile.transition ? ' selected' : '');
      option.setAttribute('role', 'option');
      const descriptions = { fade:'Clean dissolve', morph:'Soft FX morph', glitch:'Digital burst', flash:'Quick flash', swipe:'Directional sweep' };
      const icons = { fade:'◌', morph:'✦', glitch:'⌁', flash:'✧', swipe:'➜' };
      option.innerHTML = `<span class="gi-transition-option-icon">${icons[key]}</span><span class="gi-transition-option-copy"><b>${label}</b><small>${descriptions[key]}</small></span>${key===profile.transition?'<span class="gi-transition-check">✓</span>':''}`;
      on(option,'click',()=>{
        setGestureProfile(g,{transition:key});
        transitionButton.querySelector('.gi-transition-current-label').textContent = label;
        transitionMenu.querySelectorAll('.gesture-transition-option').forEach(el=>el.classList.toggle('selected',el===option));
        transitionMenu.querySelectorAll('.gi-transition-check').forEach(el=>el.remove());
        option.insertAdjacentHTML('beforeend','<span class="gi-transition-check">✓</span>');
        transitionWrap.classList.remove('open');
        transitionButton.setAttribute('aria-expanded','false');
        transitionMenu.classList.remove('open');
        if(frameState.gesture.confirmed===g && settings.controlMode==='gesture'){
          renderer.setTransitionStyle(key);
        }
      });
      transitionMenu.appendChild(option);
    });

    on(transitionButton,'click',(ev)=>{
      ev.stopPropagation();
      const wasOpen=transitionWrap.classList.contains('open');
      closeGestureMenus();
      if(!wasOpen){
        transitionWrap.classList.add('open');
        transitionButton.setAttribute('aria-expanded','true');
        positionGestureMenu(transitionMenu, transitionButton, 'transition');
        transitionMenu.classList.add('open');
      }
    });
    transitionWrap.appendChild(transitionButton);

    const advanced = document.createElement('button');
    advanced.type='button';
    advanced.className='gi-advanced-toggle';
    advanced.innerHTML='<span>Advanced FX</span><span class="gi-advanced-chevron">⌄</span>';
    const advancedPanel = document.createElement('div');
    advancedPanel.className='gi-advanced-panel';
    advancedPanel.innerHTML='<div class="gi-advanced-title">GESTURE FX LAB</div>';

    const makeProfileSlider=(label,key,min,max,step,format)=>{
      const wrap=document.createElement('label');
      wrap.className='gi-advanced-control';
      wrap.innerHTML=`<span><b>${label}</b><em>${format(profile[key])}</em></span>`;
      const input=document.createElement('input');
      input.type='range'; input.min=min; input.max=max; input.step=step; input.value=profile[key];
      input.setAttribute('aria-label',`${d.label} ${label}`);
      on(input,'input',()=>{
        const v=parseFloat(input.value);
        wrap.querySelector('em').textContent=format(v);
        setGestureProfile(g,{[key]:v});
        if(frameState.gesture.confirmed===g && settings.controlMode==='gesture') applyEffectParamsToRenderer();
      });
      wrap.appendChild(input);
      return wrap;
    };
    advancedPanel.append(
      makeProfileSlider('Motion','motion',0,1,0.05,v=>`${Math.round(v*100)}%`),
      makeProfileSlider('Trail','trail',0,1,0.05,v=>`${Math.round(v*100)}%`),
      makeProfileSlider('Trail time','trailDuration',0,0.8,0.05,v=>`${v.toFixed(2)}s`),
      makeProfileSlider('Transition time','transitionMs',120,900,20,v=>`${Math.round(v)}ms`)
    );
    on(advanced,'click',()=>{
      const open=advancedPanel.classList.toggle('open');
      advanced.classList.toggle('open',open);
    });
    const resetAdvanced = document.createElement('button');
    resetAdvanced.type = 'button';
    resetAdvanced.className = 'gi-reset-button';
    resetAdvanced.innerHTML = '<span>↺</span><span>Reset FX Lab</span>';
    on(resetAdvanced, 'click', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      settings.gestureProfiles[g] = { ...DEFAULT_GESTURE_PROFILE };
      saveSettings();
      buildGestureList();
      if (frameState.gesture.confirmed === g && settings.controlMode === 'gesture') applyEffectParamsToRenderer();
    });
    advancedPanel.append(resetAdvanced);

    controls.append(intensityWrap, speedWrap, transitionWrap, advanced, advancedPanel);
    row.append(indexBadge, iconWrap, info, selectWrap, controls);
    list.appendChild(row);
  });
}

document.addEventListener('click', (ev) => {
  if (ev.target.closest('.gi-select-wrap') || ev.target.closest('.gesture-effect-menu') || ev.target.closest('.gi-transition-wrap') || ev.target.closest('.gesture-transition-menu')) return;
  closeGestureMenus();
  if (!ev.target.closest('.default-transition-picker')) {
    defaultTransitionPicker?.classList.remove('open');
    defaultTransitionButton?.setAttribute('aria-expanded','false');
  }
});

document.querySelectorAll('.mode-btn').forEach((btn) => on(btn, 'click', () => {
  settings.controlMode = btn.dataset.mode;
  saveSettings();
  syncControlModeUI();
}));
function syncControlModeUI() {
  document.querySelectorAll('.mode-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === settings.controlMode));
}

/* ------------------------------- settings wiring ---------------------------- */
function segmented(id, key, onChange) {
  const row = $(id);
  row.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.val === String(settings[key]));
    on(btn, 'click', () => {
      settings[key] = btn.dataset.val;
      row.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      saveSettings();
      onChange && onChange(btn.dataset.val);
    });
  });
}
segmented('#set-smoothness', 'smoothness', (v) => tracker.setSmoothness(v));
segmented('#set-performance', 'performanceMode', (v) => tracker.setPerformanceMode(v));
segmented('#set-border-color', 'borderColor');
segmented('#set-frame-mode', 'frameMode', (v) => {
  $('#custom-corner-row').classList.toggle('hidden', v !== 'custom');
  tracker.setFrameMode(v, settings.customSlots);
});
segmented('#set-facing', 'facingMode', () => { if (state.cameraStarted) startCamera(); });
segmented('#set-resolution', 'resolution', () => { if (state.cameraStarted) startCamera(); });
segmented('#fit-mode-row', 'fitMode', (v) => media.setFitMode(v));
$('#custom-corner-row').classList.toggle('hidden', settings.frameMode !== 'custom');

function slider(id, key, apply) {
  const el = $(id);
  el.value = settings[key];
  apply && apply(settings[key]);
  on(el, 'input', () => {
    settings[key] = parseFloat(el.value);
    saveSettings();
    apply && apply(settings[key]);
  });
}
slider('#set-sensitivity', 'sensitivity', (v) => tracker.setSensitivity(v));
slider('#set-intensity', 'intensity');
slider('#set-glow', 'glow');
slider('#set-glitch', 'glitch');
slider('#set-rgbsplit', 'rgbSplit');
slider('#set-scanline', 'scanline');
slider('#set-confirm', 'confirmMs', (v) => tracker.setGestureConfirmMs(v));
slider('#set-capture-timer', 'captureTimer', (v) => { $('#capture-timer-label').textContent = `${Math.round(v)}s`; });
$('#capture-timer-label').textContent = `${Math.round(settings.captureTimer)}s`;

function toggle(id, key, apply) {
  const el = $(id);
  el.checked = settings[key];
  apply && apply(settings[key]);
  on(el, 'change', () => {
    settings[key] = el.checked;
    saveSettings();
    apply && apply(settings[key]);
  });
}
toggle('#set-points', 'showPoints');
toggle('#set-border', 'showBorder');
toggle('#set-gesture-on', 'gestureOn');
on($('#set-motion'), 'input', () => { settings.motionReactivity = parseFloat($('#set-motion').value); saveSettings(); });
on($('#set-trail-amount'), 'input', () => { settings.trailAmount = parseFloat($('#set-trail-amount').value); saveSettings(); });
on($('#set-trail-duration'), 'input', () => { settings.trailDuration = parseFloat($('#set-trail-duration').value); saveSettings(); });
slider('#set-impact-threshold', 'impactThreshold');
slider('#set-echo-count', 'echoCount');
toggle('#set-impact', 'impactEnabled');
toggle('#set-echo', 'echoEnabled');
toggle('#set-gesture-shortcuts', 'gestureShortcuts');
toggle('#set-distance-fx', 'distanceFx');
slider('#set-distance-sensitivity', 'distanceSensitivity');
toggle('#set-hold-fx', 'holdFx');
slider('#set-hold-threshold', 'holdThreshold', (v) => tracker.setHoldThreshold(v));
slider('#set-hold-boost', 'holdBoost');
on($('#two-hand-control'),'click',(e)=>{
  const b=e.target.closest('[data-twohand]'); if(!b) return;
  settings.twoHandControl=b.dataset.twohand;
  document.querySelectorAll('#two-hand-control [data-twohand]').forEach(x=>x.classList.toggle('active',x===b));
  saveSettings();
});
document.querySelectorAll('#two-hand-control [data-twohand]').forEach(b=>b.classList.toggle('active',b.dataset.twohand===settings.twoHandControl));
tracker.setPerformanceMode(settings.performanceMode || 'auto');
toggle('#set-pinch-pulse','pinchPulse');
slider('#set-pinch-strength','pinchStrength');
toggle('#set-gesture-combo', 'gestureCombo');
slider('#set-gesture-combo-sensitivity', 'gestureComboSensitivity');
$('#hold-threshold-label').textContent = `${(settings.holdThreshold || 900)/1000}s`;
on($('#set-hold-threshold'),'input',()=>$('#hold-threshold-label').textContent=`${(parseFloat($('#set-hold-threshold').value)/1000).toFixed(1)}s`);

const defaultTransitionPicker = $('#default-transition-picker');
const defaultTransitionButton = $('#set-transition-style');
const defaultTransitionMenu = $('#default-transition-menu');
const defaultTransitionNames = { fade:'Fade', morph:'Morph', glitch:'Glitch', flash:'Flash', swipe:'Swipe' };
const defaultTransitionIcons = { fade:'◌', morph:'✦', glitch:'⌁', flash:'✧', swipe:'➜' };
function syncDefaultTransitionPicker() {
  const key = settings.transitionStyle || 'morph';
  if (!defaultTransitionPicker) return;
  const label = defaultTransitionPicker.querySelector('.default-transition-label');
  const icon = defaultTransitionPicker.querySelector('.default-transition-icon');
  if (label) label.textContent = defaultTransitionNames[key] || 'Morph';
  if (icon) icon.textContent = defaultTransitionIcons[key] || '✦';
  defaultTransitionMenu?.querySelectorAll('.default-transition-option').forEach(opt => {
    const selected = opt.dataset.value === key;
    opt.classList.toggle('selected', selected);
    opt.setAttribute('aria-selected', selected ? 'true' : 'false');
    let check = opt.querySelector('.default-transition-check');
    if (selected && !check) { check = document.createElement('span'); check.className='default-transition-check'; check.textContent='✓'; opt.appendChild(check); }
    if (!selected && check) check.remove();
  });
}
if (defaultTransitionButton && defaultTransitionMenu) {
  on(defaultTransitionButton, 'click', (ev) => {
    ev.stopPropagation();
    const open = defaultTransitionPicker.classList.toggle('open');
    defaultTransitionButton.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  defaultTransitionMenu.querySelectorAll('.default-transition-option').forEach(option => {
    on(option, 'click', (ev) => {
      ev.stopPropagation();
      const key = option.dataset.value;
      settings.transitionStyle = key;
      if (renderer) renderer.setTransitionStyle(key);
      saveSettings();
      syncDefaultTransitionPicker();
      defaultTransitionPicker.classList.remove('open');
      defaultTransitionButton.setAttribute('aria-expanded','false');
    });
  });
  syncDefaultTransitionPicker();
}
toggle('#set-mirror', 'mirror', (v) => {
  tracker.setMirrored(v);
  videoEl.classList.toggle('unmirrored', !v);
  if (capture) capture.setMirrored(v);
});

function applyEffectParamsToRenderer() {
  if (!renderer) return;
  const base = { intensity: settings.intensity, glow: settings.glow, glitch: settings.glitch, rgbSplit: settings.rgbSplit, scanline: settings.scanline, speed: 1, motionReactivity: settings.motionReactivity, trailAmount: settings.trailAmount, trailDuration: settings.trailDuration, distanceFx: settings.distanceFx, distanceSensitivity: settings.distanceSensitivity, holdFx: settings.holdFx, holdBoost: settings.holdBoost };
  if (settings.controlMode === 'gesture' && state.activeGesture) {
    const profile = getGestureProfile(state.activeGesture);
    base.intensity = profile.intensity;
    base.speed = profile.speed;
    base.motionReactivity = profile.motion;
    base.trailAmount = profile.trail;
    base.trailDuration = profile.trailDuration;
    renderer.setTransitionStyle(profile.transition || 'morph');
    renderer.transitionMs = Math.max(120, Math.min(900, Number(profile.transitionMs) || 420));
    // Keep the existing global effect-character controls, but scale their
    // contribution with the selected gesture's intensity.
    base.glow = Math.min(1, settings.glow * (0.55 + profile.intensity * 0.45));
    base.glitch = Math.min(1, settings.glitch * (0.45 + profile.intensity * 0.55));
    base.rgbSplit = Math.min(1, settings.rgbSplit * (0.45 + profile.intensity * 0.55));
    base.scanline = Math.min(1, settings.scanline * (0.45 + profile.intensity * 0.55));
  }
  const comboPulse = performance.now() < state.gestureComboUntil ? Math.max(0, 1 - (performance.now() - (state.gestureComboUntil - 360)) / 360) : 0;
  if (comboPulse > 0) {
    base.intensity = Math.min(1, base.intensity * (1 + 0.38 * comboPulse));
    base.speed = Math.min(2.2, base.speed * (1 + 0.28 * comboPulse));
    base.motionReactivity = Math.min(1, base.motionReactivity * (1 + 0.18 * comboPulse));
  }
  renderer.setParams(base);
}

function buildCustomCornerPickers() {
  const wrap = $('#custom-corners');
  wrap.innerHTML = '';
  ['TL', 'TR', 'BR', 'BL'].forEach((corner) => {
    const sel = document.createElement('select');
    FINGER_OPTIONS.forEach((opt) => {
      const o = document.createElement('option');
      o.value = `${opt.side}:${opt.landmark}`;
      o.textContent = `${corner} \u2192 ${opt.label}`;
      const existing = settings.customSlots.find((s) => s.corner === corner);
      if (existing && existing.side === opt.side && existing.landmark === opt.landmark) o.selected = true;
      sel.appendChild(o);
    });
    on(sel, 'change', () => {
      const [side, landmark] = sel.value.split(':');
      const slot = settings.customSlots.find((s) => s.corner === corner);
      slot.side = side; slot.landmark = parseInt(landmark, 10);
      saveSettings();
      tracker.setFrameMode('custom', settings.customSlots);
    });
    wrap.appendChild(sel);
  });
}

/* ------------------------------- clean / debug buttons ---------------------- */
on($('#clean-btn'), 'click', () => {
  settings.cleanMode = !settings.cleanMode;
  $('#clean-btn').classList.toggle('active', settings.cleanMode);
  saveSettings();
});
on($('#debug-btn'), 'click', () => {
  settings.debugOn = !settings.debugOn;
  $('#debug-btn').classList.toggle('active', settings.debugOn);
  debugPanel.classList.toggle('hidden', !settings.debugOn);
  saveSettings();
});

/* ------------------------------- clear display ------------------------------ */
let displayCleared = false;
function setDisplayCleared(cleared) {
  displayCleared = !!cleared;
  document.body.classList.toggle('display-cleared', displayCleared);
  $('#display-btn')?.classList.toggle('active', displayCleared);
  $('#display-restore-btn')?.classList.toggle('visible', displayCleared);
  // The FX shortcut HUD is intentionally a Clear Display-only HUD.
  // Never leave it visible after the full interface is restored.
  if (!displayCleared) {
    cleanFxIndicator?.classList.add('hidden');
    cleanFxIndicator?.classList.remove('pulse');
  }
  if (displayCleared) closeSheets();
}
on($('#display-btn'), 'click', () => setDisplayCleared(true));
on($('#display-restore-btn'), 'click', () => setDisplayCleared(false));
function handleGestureShortcut(gname) {
  if (!settings.gestureShortcuts || !gname) return;
  if (gname === 'Pinky_Clear') {
    setDisplayCleared(true);
    showDisplayShortcutIndicator('CLEAR DISPLAY', 'PINKY', '✦');
  } else if (gname === 'Pinky_Ring_Restore') {
    setDisplayCleared(false);
  }
}

/* ------------------------------- media upload -------------------------------- */
function triggerMediaPicker() { mediaInput.click(); }
on($('#add-media-btn'), 'click', triggerMediaPicker);
on($('#add-media-btn-2'), 'click', triggerMediaPicker);
function syncMediaUI() {
  const has = media.hasUserMedia;
  const nameEl = $('#media-name');
  const removeBtn = $('#remove-media-btn');
  if (nameEl) nameEl.textContent = has ? `${media.kind === 'video' ? '\u{1F3A5}' : '\u{1F5BC}'} ${media.name}` : 'None — showing live camera';
  removeBtn?.classList.toggle('hidden', !has);
}
on($('#remove-media-btn'), 'click', () => {
  media.clear();
  syncMediaUI();
  flashSaveToast('Media removed — showing live camera.');
});
on(mediaInput, 'change', async () => {
  const file = mediaInput.files && mediaInput.files[0];
  if (!file) return;
  try {
    const info = await media.loadFile(file);
    syncMediaUI();
  } catch (err) {
    console.error('[app] media load failed', err);
    flashSaveToast('Could not load that file.');
  }
  mediaInput.value = '';
});

/* ------------------------------- capture timer ------------------------------- */
async function waitForCaptureTimer() {
  const seconds = Math.max(0, Math.round(settings.captureTimer || 0));
  if (!seconds) return;
  const overlay = $('#capture-countdown');
  const number = $('#capture-countdown-number');
  const btn = $('#capture-btn');
  btn.classList.add('timer-active');
  overlay.classList.remove('hidden');
  try {
    for (let n = seconds; n >= 1; n--) {
      number.textContent = n;
      number.style.animation = 'none'; void number.offsetWidth; number.style.animation = 'countPulse .9s ease both';
      await new Promise(r => setTimeout(r, 1000));
    }
  } finally { overlay.classList.add('hidden'); btn.classList.remove('timer-active'); }
}

/* ------------------------------- capture / record ---------------------------- */
const saveToastClose = $('#save-toast-close');
if (saveToastClose) on(saveToastClose, 'click', () => {
  saveToast.classList.add('hidden');
});

function flashSaveToast(text, link) {
  saveToastText.textContent = text;
  const preview = $('#save-toast-preview');
  const videoPreview = $('#save-toast-video');
  clearTimeout(flashSaveToast._t);
  if (link) {
    const isVideo = link.kind === 'video' || String(link.mimeType || '').startsWith('video/');
    saveToastLink.href = link.url;
    saveToastLink.download = link.filename;
    saveToastLink.classList.remove('hidden');
    saveToastLink.textContent = isVideo ? 'SAVE VIDEO' : 'SAVE PHOTO';
    saveToastLink.onclick = () => {
      // Keep the object URL alive through the browser's download click, then
      // dismiss the result card. Users can take another capture afterward.
      setTimeout(() => saveToast.classList.add('hidden'), 250);
    };
    if (preview) {
      preview.removeAttribute('src');
      preview.classList.toggle('hidden', isVideo);
    }
    if (videoPreview) {
      videoPreview.pause();
      videoPreview.removeAttribute('src');
      videoPreview.classList.toggle('hidden', !isVideo);
      if (isVideo) {
        videoPreview.src = link.url;
        videoPreview.load();
        videoPreview.play().catch(() => {});
      }
    }
    saveToast.classList.remove('hidden');
  } else {
    saveToastLink.classList.add('hidden');
    if (preview) { preview.removeAttribute('src'); preview.classList.add('hidden'); }
    if (videoPreview) { videoPreview.pause(); videoPreview.removeAttribute('src'); videoPreview.classList.add('hidden'); }
    saveToast.classList.remove('hidden');
    flashSaveToast._t = setTimeout(() => saveToast.classList.add('hidden'), 4500);
  }
}

on($('#capture-btn'), 'click', async () => {
  if (!capture || state.captureBusy || !state.cameraStarted) return;
  state.captureBusy = true;
  $('#capture-btn').classList.add('capturing');
  try {
    await waitForCaptureTimer();
    const { url, filename } = await capture.captureScreenshot();
    flashSaveToast('Photo captured \u2014', { url, filename });
  } catch (err) {
    console.error('[app] screenshot failed', err);
    flashSaveToast('Could not capture a screenshot.');
  } finally {
    state.captureBusy = false;
    $('#capture-btn').classList.remove('capturing');
  }
});

on($('#record-btn'), 'click', async () => {
  if (!capture) return;
  if (!state.recording) {
    try {
      await capture.startRecording();
      state.recording = true;
      state.recordStartedAt = performance.now();
      recIndicator.classList.remove('hidden');
      $('#record-btn').classList.add('recording');
    } catch (err) {
      console.error('[app] recording failed to start', err);
      flashSaveToast(err.message || 'Recording is unavailable in this browser.');
    }
  } else {
    try {
      const result = await capture.stopRecording();
      state.recording = false;
      recIndicator.classList.add('hidden');
      $('#record-btn').classList.remove('recording');
      const formatLabel = result.nativeMp4 ? 'MP4' : 'WebM (MP4 not supported by this browser)';
      flashSaveToast(`Recording ready \u2014 ${formatLabel}`, { url: result.url, filename: result.filename, mimeType: result.mimeType, kind: 'video' });
    } catch (err) {
      console.error('[app] recording failed to stop', err);
      state.recording = false;
      recIndicator.classList.add('hidden');
      $('#record-btn').classList.remove('recording');
      flashSaveToast(err?.message || 'Could not finish the recording.');
    }
  }
});

/* ------------------------------- overlays ------------------------------------ */
function showError(title, message) {
  $('#error-title').textContent = title;
  $('#error-message').textContent = message;
  $('#error-overlay').classList.remove('hidden');
}
function hideError() { $('#error-overlay').classList.add('hidden'); }
on($('#error-dismiss-btn'), 'click', hideError);
on($('#error-retry-btn'), 'click', async () => { hideError(); await startCamera(); });

on($('#get-started-btn'), 'click', async () => {
  $('#first-launch').classList.add('hidden');
  try { localStorage.setItem('fff_seen_launch', '1'); } catch (e) { /* ignore */ }
  await startCamera();
});
on($('#skip-launch-btn'), 'click', () => {
  $('#first-launch').classList.add('hidden');
  try { localStorage.setItem('fff_seen_launch', '1'); } catch (e) { /* ignore */ }
});

/* ------------------------------- camera --------------------------------------- */
async function startCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showError('Camera unsupported', 'This browser doesn\u2019t support camera access. Try a recent version of Chrome or Safari.');
    return;
  }
  try {
    tracker.stopCamera();
    await tracker.startCamera({ facingMode: settings.facingMode, resolution: settings.resolution });
    videoEl.classList.toggle('unmirrored', !settings.mirror);
    tracker.setMirrored(settings.mirror);
    state.cameraStarted = true;
    state.testMode = false;
    $('#start-camera-btn').classList.add('on');
    $('#start-camera-btn').setAttribute('aria-label', 'Turn camera off');
    hideError();
  } catch (err) {
    console.error('[app] camera start failed', err);
    state.cameraStarted = false;
    $('#start-camera-btn').classList.remove('on');
    $('#start-camera-btn').setAttribute('aria-label', 'Turn camera on');
    if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
      showError('Camera access needed', 'Camera permission was denied. Enable it in your browser\u2019s site settings, or try Test Shape below to explore the app without a camera.');
    } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
      showError('No camera found', 'This device doesn\u2019t have an accessible camera.');
    } else if (err.name === 'NotReadableError') {
      showError('Camera busy', 'Another app may be using the camera. Close it and try again.');
    } else {
      showError('Camera error', err.message || 'Something went wrong starting the camera.');
    }
  }
}
on($('#start-camera-btn'), 'click', () => {
  if (state.cameraStarted) {
    tracker.stopCamera();
    state.cameraStarted = false;
    $('#start-camera-btn').classList.remove('on');
    $('#start-camera-btn').setAttribute('aria-label', 'Turn camera on');
  } else {
    startCamera();
  }
});

/* ------------------------------- test shape ------------------------------------ */
on($('#test-shape-btn'), 'click', () => {
  state.testMode = !state.testMode;
  $('#test-shape-btn').classList.toggle('active', state.testMode);
  $('#test-shape-btn').textContent = state.testMode ? 'Stop Test Shape' : 'Test Shape (no camera needed)';
});
function testShapeCorners(w, h, timeMs) {
  const cx = w / 2, cy = h / 2;
  const t = timeMs / 1000;
  const base = Math.min(w, h) * 0.26;
  const wobble = Math.sin(t * 0.6) * 0.12;
  const scale = base * (1 + Math.sin(t * 0.4) * 0.06);
  const angle = Math.sin(t * 0.3) * 0.1;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const rot = (x, y) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos });
  return [
    rot(-scale, -scale * (1 + wobble)),
    rot(scale, -scale),
    rot(scale * (1 - wobble * 0.5), scale),
    rot(-scale, scale),
  ];
}

/* ------------------------------- status / overlay drawing ---------------------- */
function updateStatusPill(frameState) {
  let text, s;
  if (state.testMode) { text = '\u25C9 Test Shape'; s = 'locked'; }
  else if (!state.cameraStarted) { text = 'Show both hands'; s = 'idle'; }
  else if (!state.trackingAvailable) { text = 'Hand tracking unavailable'; s = 'error'; }
  else if (frameState.corners) {
    const flashing = performance.now() < state.lockedFlashUntil;
    text = flashing ? 'FRAME LOCKED' : '\u2713 Hands Locked'; s = 'locked';
  } else if (frameState.handsDetected > 0) { text = 'Tracking\u2026'; s = 'tracking'; }
  else { text = 'Show both hands'; s = 'waiting'; }
  statusText.textContent = text;
  statusPill.dataset.state = s;
}

function showDisplayShortcutIndicator(label, detail, icon='✦') {
  if (!cleanFxIndicator) return;
  cleanFxIndicatorIcon.textContent = icon;
  cleanFxIndicatorLabel.textContent = label;
  const fx = renderer?.currentEffect || settings.manualEffect;
  cleanFxIndicatorEffect.textContent = `${(EFFECT_DISPLAY[fx] || fx || 'FX').toUpperCase()} FX • ${detail}`;
  cleanFxIndicator.classList.remove('hidden');
  cleanFxIndicator.classList.remove('pulse');
  void cleanFxIndicator.offsetWidth;
  cleanFxIndicator.classList.add('pulse');
  clearTimeout(showDisplayShortcutIndicator._t);
  showDisplayShortcutIndicator._t = setTimeout(() => cleanFxIndicator.classList.add('hidden'), 2200);
}

function showCleanFxIndicator(gname, effectName, label='FX CHANGED') {
  if (!cleanFxIndicator) return;
  const d = gname ? GESTURE_DISPLAY[gname] : null;
  const fx = effectName || (gname ? settings.gestureMap[gname] : renderer?.currentEffect) || settings.manualEffect;
  cleanFxIndicatorIcon.textContent = d?.icon || EFFECT_ICON[fx] || '✦';
  cleanFxIndicatorLabel.textContent = d ? `${d.label.toUpperCase()} • ${label}` : label;
  cleanFxIndicatorEffect.textContent = `${(EFFECT_DISPLAY[fx] || fx || 'FX').toUpperCase()} FX`;
  cleanFxIndicator.classList.remove('hidden');
  cleanFxIndicator.classList.remove('pulse');
  void cleanFxIndicator.offsetWidth;
  cleanFxIndicator.classList.add('pulse');
  clearTimeout(showCleanFxIndicator._t);
  showCleanFxIndicator._t = setTimeout(() => cleanFxIndicator.classList.add('hidden'), 1800);
}

function showGestureToast(gname) {
  const d = GESTURE_DISPLAY[gname];
  if (!d) return;
  gestureIcon.textContent = d.icon;
  gestureName.textContent = d.label;
  const currentFx = settings.gestureMap[gname] || GESTURE_EFFECT_MAP[gname] || renderer?.currentEffect || settings.manualEffect;
  gestureEffectEl.textContent = `${(EFFECT_DISPLAY[currentFx] || currentFx || 'FX').toUpperCase()} FX`;
  gestureToast.classList.remove('hidden');
  showCleanFxIndicator(gname, settings.gestureMap[gname], 'FX CHANGED');
  state.lastToastAt = performance.now();
  clearTimeout(showGestureToast._t);
  showGestureToast._t = setTimeout(() => gestureToast.classList.add('hidden'), 2000);
}

function drawOverlay(frameState) {
  const ctx = debugCanvasEl.getContext('2d');
  ctx.clearRect(0, 0, debugCanvasEl.width, debugCanvasEl.height);
  const corners = frameState.corners;
  if (!corners) return;
  const op = frameState.opacity ?? 1;

  if (settings.showBorder && BORDER_COLORS[settings.borderColor]) {
    ctx.globalAlpha = op;
    ctx.strokeStyle = BORDER_COLORS[settings.borderColor];
    ctx.lineWidth = 2 * (window.devicePixelRatio || 1);
    ctx.beginPath();
    ctx.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
    ctx.closePath();
    ctx.stroke();
  }

  if (settings.showPoints && !settings.cleanMode && !displayCleared) {
    ctx.globalAlpha = op;
    ctx.fillStyle = '#f4f5fa';
    corners.forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, 5 * (window.devicePixelRatio || 1), 0, Math.PI * 2); ctx.fill(); });
  }

  if (settings.debugOn && !state.testMode && !displayCleared) {
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#55ffb8';
    (frameState.hands || []).forEach((h) => {
      h.screenLandmarks.forEach((p) => { ctx.beginPath(); ctx.arc(p.x, p.y, 2.5 * (window.devicePixelRatio || 1), 0, Math.PI * 2); ctx.fill(); });
    });
  }
  ctx.globalAlpha = 1;
}

function updateDebugPanel(frameState) {
  $('#dbg-fps').textContent = String(frameState.fps || 0);
  $('#dbg-hands').textContent = String(frameState.handsDetected || 0);
  $('#dbg-gesture').textContent = frameState.gesture.raw ? frameState.gesture.raw.name : '\u2013';
  $('#dbg-effect').textContent = renderer ? renderer.currentEffect : '\u2013';
  $('#dbg-conf').textContent = frameState.gesture.raw ? frameState.gesture.raw.confidence.toFixed(2) : '\u2013';
}

/* ------------------------------- resize ---------------------------------------- */
function resizeCanvases() {
  // Mobile browsers pay a large cost for high-DPR full-screen canvases.
  // Keep enough resolution for a clean frame while avoiding needless 2x/3x
  // pixel work during camera + effects + tracking.
  const mobile = matchMedia('(max-width: 900px)').matches;
  const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.25 : 1.5);
  const rect = appEl.getBoundingClientRect();
  const w = Math.max(1, Math.round(rect.width * dpr));
  const h = Math.max(1, Math.round(rect.height * dpr));
  debugCanvasEl.width = w; debugCanvasEl.height = h;
  if (renderer) renderer.resize(w, h);
  tracker.setCanvasSize(w, h);
}
on(window, 'resize', resizeCanvases);
on(window, 'orientationchange', () => setTimeout(resizeCanvases, 200));

/* ------------------------------- main loop -------------------------------------- */
/**
 * Crops the live camera at whatever screen region the tracked box currently
 * bounds, in the video's own source-pixel space. This is what makes the box
 * read as a filter over what's actually behind it (a "window") instead of a
 * separate picture, whenever the user hasn't uploaded their own media.
 */
function updateRendererSource(frameState) {
  if (!renderer) return;
  const w = effectCanvasEl.width, h = effectCanvasEl.height;
  if (state.testMode) {
    renderer.setSourceMode('media');
    renderer.setTextureSource(media.getFrame(null));
    return;
  }
  if (!state.cameraStarted || !videoEl.videoWidth) return;

  // The renderer now uses a screen-aligned camera texture. There is no
  // separate video-transform API to update; the fingertip quad is only the mask.

  if (media.hasUserMedia) {
    renderer.setSourceMode('media');
    renderer.setTextureSource(media.getFrame(null));
  } else {
    // Upload a screen-aligned copy of the live camera. The renderer applies
    // the browser's cover crop + mirror in 2D first, so the shader samples the
    // exact same pixels the user sees. The fingertip quadrilateral is then only
    // a mask; moving fingers never changes the camera texture geometry.
    renderer.setSourceMode('camera');
    renderer.updateCameraSource(videoEl, settings.mirror);
  }
}

function applyEffectForFrame(frameState) {
  if (!renderer) return;
  if (settings.controlMode === 'manual') {
    state.activeGesture = null;
    renderer.setTransitionStyle(settings.transitionStyle || 'morph');
    renderer.setEffect(settings.manualEffect);
  } else if (settings.controlMode === 'locked') {
    state.activeGesture = null;
    // intentionally inert — current effect stays whatever it already is
  } else {
    const g = frameState.gesture;
    // Keep the last confirmed effect while the user repositions their hands.
    // A temporary loss of gesture classification must not replace the active
    // effect or blank the visual. Only a newly confirmed gesture changes it.
    if (settings.gestureOn && g.confirmed && g.effect) {
      state.activeGesture = g.confirmed;
      const gp = getGestureProfile(g.confirmed || state.activeGesture);
      renderer.setTransitionStyle(gp.transition || 'morph');
      renderer.transitionMs = Math.max(120, Math.min(900, Number(gp.transitionMs) || 420));
      renderer.setEffect(g.effect, gp.transition || 'morph');
      if (g.justChanged) showGestureToast(g.confirmed);
    }
    if (frameState.shortcut?.justChanged && frameState.shortcut.confirmed) {
      handleGestureShortcut(frameState.shortcut.confirmed);
    }
  }
  syncFxGridUI();
}

function updateFrameMotion(corners, now) {
  const m = state.motion;
  if (!corners || corners.length !== 4) {
    m.speed *= 0.82; m.vx *= 0.82; m.vy *= 0.82; m.rotationSpeed *= 0.78;
    return m;
  }
  const cx = corners.reduce((a,p)=>a+p.x,0)/4;
  const cy = corners.reduce((a,p)=>a+p.y,0)/4;
  const angle = Math.atan2(corners[1].y-corners[0].y, corners[1].x-corners[0].x);
  const minDim = Math.max(1, Math.min(effectCanvasEl.width, effectCanvasEl.height));
  const prev = state.motionPrev;
  if (!prev) { state.motionPrev = {cx,cy,angle,t:now}; return m; }
  const dt = Math.max(0.008, Math.min(0.12,(now-prev.t)/1000));
  const vx = (cx-prev.cx)/dt, vy=(cy-prev.cy)/dt;
  let da = angle-prev.angle;
  while (da > Math.PI) da -= Math.PI*2;
  while (da < -Math.PI) da += Math.PI*2;
  const rot = da/dt;
  const rawSpeed = Math.hypot(vx,vy)/minDim;
  const a=0.22, ar=0.18;
  m.vx += (vx/minDim-m.vx)*a;
  m.vy += (vy/minDim-m.vy)*a;
  m.speed += (Math.min(2.5,rawSpeed)-m.speed)*a;
  m.rotationSpeed += (Math.max(-8,Math.min(8,rot))-m.rotationSpeed)*ar;
  m.rotation = angle;
  state.motionPrev = {cx,cy,angle,t:now};
  return m;
}

function loop(now) {
  requestAnimationFrame(loop);

  let frameState;
  if (state.testMode) {
    frameState = {
      available: true, handsDetected: 2, corners: testShapeCorners(effectCanvasEl.width, effectCanvasEl.height, now),
      opacity: 1, fading: false, justLocked: false,
      gesture: { raw: null, confirmed: null, justChanged: false, effect: null }, hands: [], fps: 60,
    };
  } else if (state.cameraStarted) {
    frameState = tracker.update(now);
    if (frameState.justLocked) state.lockedFlashUntil = now + 900;
  } else {
    frameState = { available: false, handsDetected: 0, corners: null, opacity: 0, fading: false, justLocked: false, gesture: { raw: null, confirmed: null, justChanged: false, effect: null }, hands: [], fps: 0 };
  }

  updateStatusPill(frameState);
  updateFrameMotion(frameState.corners, now);
  state.fxDistance = frameState.handDistance || 0;
  state.fxHold = frameState.hold || { active:false, durationMs:0 };
  applyEffectForFrame(frameState);

  // Gesture combo: a confirmed gesture + hold + deliberate fast movement
  // creates a short FX burst. This is a modifier only; it never changes the
  // tracked corners or the underlying gesture classification.
  const comboSpeedThreshold = 0.42 + (1 - Number(settings.gestureComboSensitivity || 0.78)) * 0.28;
  const comboEligible = settings.gestureCombo && !!state.activeGesture && !!state.fxHold.active && state.motion.speed > comboSpeedThreshold;
  if (!comboEligible && state.motion.speed < comboSpeedThreshold * 0.62) state.gestureComboArmed = true;
  if (comboEligible && state.gestureComboArmed) {
    state.gestureComboArmed = false;
    state.gestureComboUntil = now + 360;
    if (!settings.cleanMode && !displayCleared) showCleanFxIndicator(state.activeGesture, settings.gestureMap[state.activeGesture], 'GESTURE BURST');
  }

  const pinchNow = frameState.gesture.confirmed === 'Pinch';
  if (settings.pinchPulse && frameState.gesture.justChanged && pinchNow) state.pinchPulseUntil = now + 420;
  const pinchPulse = now < state.pinchPulseUntil ? Math.max(0, 1 - (now - (state.pinchPulseUntil - 420)) / 420) : 0;
  const handDist = Number(frameState.handDistance) || 0;
  const contentZoom = settings.twoHandControl === 'content' ? (0.92 + handDist * 0.22 + pinchPulse * 0.08 * (settings.pinchStrength || 0)) : 1;
  const contentRotation = settings.twoHandControl === 'content' ? state.motion.rotation * 0.18 : 0;

  const zoomTarget = (settings.controlMode === 'gesture' && frameState.gesture.confirmed === 'Pinch') ? 1 : 0;
  state.zoomAmount += (zoomTarget - state.zoomAmount) * 0.15;

  if (rendererOk) {
    applyEffectParamsToRenderer();
    updateRendererSource(frameState);
    renderer.render({
      corners: frameState.corners,
      // A locked frame should be a real processed-camera window, not a
      // semi-transparent overlay. Only use opacity for the lost-hand fade.
      opacity: frameState.fading ? frameState.opacity : (frameState.corners ? 1 : 0),
      timeMs: now,
      zoomAmount: state.zoomAmount,
      motion: { ...state.motion, reactivity: settings.motionReactivity, handDistance: state.fxDistance || 0, distanceSensitivity: settings.distanceSensitivity || 0.65, distanceFx: settings.distanceFx !== false, holdActive: !!state.fxHold.active, holdBoost: settings.holdBoost || 0, pinchPulse, pinchStrength: settings.pinchStrength || 0.35, contentZoom, contentRotation },
      experimental: {
        impactEnabled: settings.impactEnabled,
        impactThreshold: settings.impactThreshold,
        echoEnabled: settings.echoEnabled,
        echoCount: settings.echoCount
      }
    });
  }

  drawOverlay(frameState);
  if (settings.debugOn) updateDebugPanel(frameState);

  if (state.recording) {
    const secs = Math.floor((now - state.recordStartedAt) / 1000);
    recTimeEl.textContent = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
  }
}

/* ------------------------------- init -------------------------------------------- */
async function init() {
  rendererOk = safe('WebGL renderer', () => { renderer = new EffectRenderer(effectCanvasEl); renderer.setTransitionStyle(settings.transitionStyle || 'morph'); });
  if (!rendererOk) {
    showError('Graphics unavailable', 'This browser/device doesn\u2019t support WebGL, which Finger Frame FX needs to render effects. Try updating your browser.');
  }

  capture = new Capture({ videoEl, effectCanvas: effectCanvasEl });
  capture.setMirrored(settings.mirror);

  buildFxGrid();
  buildGestureList();
  buildCustomCornerPickers();
  syncControlModeUI();
  document.querySelector(`.mode-btn[data-mode="${settings.controlMode}"]`)?.classList.add('active');

  tracker.setSmoothness(settings.smoothness);
  tracker.setSensitivity(settings.sensitivity);
  tracker.setGestureConfirmMs(settings.confirmMs);
  tracker.setFrameMode(settings.frameMode, settings.customSlots);
  tracker.setMirrored(settings.mirror);
  media.setFitMode(settings.fitMode);

  resizeCanvases();

  tracker.initModel()
    .then(() => { state.trackingAvailable = true; })
    .catch((err) => {
      console.error('[app] MediaPipe failed to initialize \u2014 camera, Test Shape, and media upload still work.', err);
      state.trackingAvailable = false;
    });

  let seenLaunch = false;
  try { seenLaunch = localStorage.getItem('fff_seen_launch') === '1'; } catch (e) { /* ignore */ }
  if (seenLaunch) $('#first-launch').classList.add('hidden');

  requestAnimationFrame(loop);
}

init();
