import { drawStamp, FILTER_IDS } from './studio.js';

// Draws the broadcaster's picture onto one canvas: camera only, screen only, or screen with the
// camera as a picture-in-picture. Viewers always receive the same canvas track, so switching
// layout or filter mid-stream needs no reconnection.
// A Web Worker drives the redraw because rAF/timers pause when the streamer switches to the
// window they are sharing.
// On a phone (`fitToCamera`) the canvas follows the camera's own size and orientation.
export const PC_LAYOUTS = ['camera', 'both', 'screen'];
export const needsCamera = (layout) => layout !== 'screen';
export const needsScreen = (layout) => layout !== 'camera';

// Where the picture-in-picture camera sits in 'both' (bottom-right, 26 % of the width).
export function pipRect(width, height, aspect = 16 / 9) {
  const w = Math.round(width * 0.26); const h = Math.round(w / aspect); const margin = Math.round(width * 0.02);
  return { x: width - w - margin, y: height - h - margin, w, h };
}
// Scale a source into a box: contain (letterbox, for screens) or cover (crop, for cameras).
export function fitRect(srcW, srcH, box, cover) {
  const scale = cover ? Math.max(box.w / srcW, box.h / srcH) : Math.min(box.w / srcW, box.h / srcH);
  const w = srcW * scale; const h = srcH * scale;
  return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}
// Canvas size for a phone camera: keep its orientation, at most 1280 on the long side.
export function cameraCanvasSize(w, h, max = 1280) {
  if (!w || !h) return null;
  const scale = Math.min(1, max / Math.max(w, h));
  return { width: Math.round(w * scale / 2) * 2, height: Math.round(h * scale / 2) * 2 };
}

export function createCompositor({ width = 1280, height = 720, fps = 30, placeholder = '', fitToCamera = false, clock = () => Date.now() } = {}) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const g = canvas.getContext('2d');
  const small = document.createElement('canvas'); const s = small.getContext('2d');
  const video = () => { const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.autoplay = true; return v; };
  const cam = video(); const scr = video();
  let layout = 'camera'; let filter = 'none'; let stamp = false; let label = '';
  const ready = (v) => v.srcObject && v.videoWidth > 0 && v.readyState >= 2;
  function draw(v, box, cover) {
    const r = fitRect(v.videoWidth, v.videoHeight, box, cover);
    g.save(); g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip(); g.drawImage(v, r.x, r.y, r.w, r.h); g.restore();
  }
  // A blurred copy of the camera made by scaling it down and back up (cheap and portable).
  function soft(r, alpha, op, factor = 10) {
    small.width = Math.max(32, Math.round(r.w / factor)); small.height = Math.max(18, Math.round(r.h / factor));
    s.drawImage(cam, 0, 0, small.width, small.height);
    g.globalAlpha = alpha; g.globalCompositeOperation = op; g.imageSmoothingQuality = 'high';
    g.drawImage(small, r.x, r.y, r.w, r.h);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  function tint(box, color, op, alpha = 1) {
    g.globalCompositeOperation = op; g.globalAlpha = alpha; g.fillStyle = color; g.fillRect(box.x, box.y, box.w, box.h);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  function vignette(box, strength) {
    const cx = box.x + box.w / 2; const cy = box.y + box.h / 2; const radius = Math.hypot(box.w, box.h) / 2;
    const gradient = g.createRadialGradient(cx, cy, radius * 0.45, cx, cy, radius);
    gradient.addColorStop(0, 'rgba(0,0,0,0)'); gradient.addColorStop(1, `rgba(0,0,0,${strength})`);
    g.fillStyle = gradient; g.fillRect(box.x, box.y, box.w, box.h);
  }
  function drawCamera(box, cover) {
    const r = fitRect(cam.videoWidth, cam.videoHeight, box, cover);
    g.save(); g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip();
    if (filter === 'pixel') {
      small.width = Math.max(16, Math.round(r.w / 26)); small.height = Math.max(9, Math.round(r.h / 26));
      s.drawImage(cam, 0, 0, small.width, small.height);
      g.imageSmoothingEnabled = false; g.drawImage(small, r.x, r.y, r.w, r.h); g.imageSmoothingEnabled = true;
    } else {
      g.drawImage(cam, r.x, r.y, r.w, r.h);
      if (filter === 'beauty') { soft(r, 0.42, 'source-over', 9); tint(box, 'rgba(255,220,205,0.12)', 'screen'); }
      else if (filter === 'warm') { tint(box, 'rgba(255,140,50,0.30)', 'soft-light'); tint(box, 'rgba(255,190,120,0.10)', 'screen'); }
      else if (filter === 'cool') { tint(box, 'rgba(60,140,255,0.32)', 'soft-light'); tint(box, 'rgba(120,190,255,0.08)', 'screen'); }
      else if (filter === 'vivid') { tint(box, 'hsl(0,100%,50%)', 'saturation', 0.45); tint(box, 'rgba(255,255,255,0.06)', 'soft-light'); }
      else if (filter === 'mono') { tint(box, '#808080', 'saturation'); tint(box, 'rgba(0,0,0,0.25)', 'soft-light'); }
      else if (filter === 'vintage') { tint(box, '#808080', 'saturation', 0.6); tint(box, 'rgba(255,196,120,0.40)', 'multiply'); tint(box, 'rgba(255,230,190,0.12)', 'screen'); vignette(box, 0.5); }
      else if (filter === 'dream') { soft(r, 0.55, 'screen', 14); tint(box, 'rgba(255,160,220,0.22)', 'soft-light'); }
    }
    g.restore();
  }
  function resizeToCamera() {
    const size = cameraCanvasSize(cam.videoWidth, cam.videoHeight);
    if (size && (canvas.width !== size.width || canvas.height !== size.height)) { canvas.width = size.width; canvas.height = size.height; }
  }
  function frame() {
    if (fitToCamera && ready(cam)) resizeToCamera();
    const W = canvas.width; const H = canvas.height;
    g.fillStyle = '#05080f'; g.fillRect(0, 0, W, H);
    const full = { x: 0, y: 0, w: W, h: H };
    const showScreen = needsScreen(layout) && ready(scr); const showCam = needsCamera(layout) && ready(cam);
    if (layout === 'camera' && showCam) drawCamera(full, true);
    else if (layout === 'screen' && showScreen) draw(scr, full, false);
    else if (layout === 'both' && (showScreen || showCam)) {
      if (showScreen) draw(scr, full, false);
      if (showCam) {
        const p = showScreen ? pipRect(W, H) : full;
        if (showScreen) { g.fillStyle = '#9ff3d4'; g.fillRect(p.x - 3, p.y - 3, p.w + 6, p.h + 6); }
        drawCamera(p, true);
      }
    } else if (placeholder) {
      g.fillStyle = '#9fb0c8'; g.font = '32px sans-serif'; g.textAlign = 'center'; g.fillText(placeholder, W / 2, H / 2);
    }
    if (label) {
      const size = Math.max(14, Math.round(W / 50));
      g.font = `600 ${size}px "Segoe UI", "Microsoft JhengHei", sans-serif`; g.textAlign = 'left'; g.textBaseline = 'middle';
      const width = g.measureText(label).width + size * 1.4;
      g.fillStyle = 'rgba(8,12,22,0.72)'; g.beginPath(); g.roundRect?.(size * 0.6, size * 0.6, width, size * 1.8, size * 0.9); g.fill();
      g.fillStyle = '#9ff3d4'; g.fillText(label, size * 1.3, size * 1.5);
    }
    if (stamp) drawStamp(g, W, H, clock());
  }
  const worker = new Worker(URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${Math.round(1000 / fps)});`], { type: 'text/javascript' })));
  worker.onmessage = frame;
  frame();
  const stream = canvas.captureStream(fps);
  const attach = (v, media) => { v.srcObject = media || null; if (media) v.play().catch(() => {}); };
  return {
    stream, track: stream.getVideoTracks()[0], canvas,
    setCamera: (media) => attach(cam, media),
    setScreen: (media) => attach(scr, media),
    setLayout: (next) => { if (PC_LAYOUTS.includes(next)) layout = next; },
    setFilter: (next) => { if (FILTER_IDS.includes(next)) filter = next; },
    setStamp: (on) => { stamp = Boolean(on); },
    setLabel: (text) => { label = String(text || '').slice(0, 60); },
    get layout() { return layout; },
    get filter() { return filter; },
    stop() { worker.terminate(); stream.getTracks().forEach((track) => track.stop()); attach(cam, null); attach(scr, null); },
  };
}
