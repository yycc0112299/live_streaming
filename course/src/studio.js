// Broadcast studio helpers: picture filters, the latency time code, server clock sync and
// built-in background music. Everything runs in the broadcaster's / viewer's browser.

// ---- Filters ---------------------------------------------------------------------------
// Drawn with canvas compositing (no ctx.filter), so they also work on iPhone Safari.
export const FILTERS = [
  { id: 'none', icon: '⚪', name: '原圖' },
  { id: 'beauty', icon: '✨', name: '美顏柔膚' },
  { id: 'warm', icon: '🌅', name: '暖陽' },
  { id: 'cool', icon: '❄️', name: '冷調' },
  { id: 'vivid', icon: '🌈', name: '鮮豔' },
  { id: 'mono', icon: '🖤', name: '黑白' },
  { id: 'vintage', icon: '📷', name: '復古' },
  { id: 'dream', icon: '💫', name: '夢幻' },
  { id: 'pixel', icon: '🟦', name: '馬賽克' },
];
export const FILTER_IDS = FILTERS.map((f) => f.id);

// ---- Playback ---------------------------------------------------------------------------
// Which player to use for one slot. WebRTC (WHEP) is under a second, but browsers cannot play
// AAC over WebRTC, so an OBS/RTMP source (H.264 + AAC) is played with HLS instead.
// `rtc`: the server re-publishes an OBS (AAC) slot with Opus as `<path>-rtc`, which WebRTC can play.
export function playbackMode(preference, tracks = [], fellBack = false, rtc = false) {
  if (preference === 'hls' || fellBack) return 'hls';
  return rtc || !(tracks || []).some((track) => /aac|mpeg-4 audio/i.test(String(track))) ? 'webrtc' : 'hls';
}
// The MediaMTX path a WebRTC viewer reads for a slot.
export function whepPath(path, source) { return source?.rtc ? `${path}-rtc` : path; }

// Music needs more than speech: stereo Opus at up to 128 kbit/s (set in the answer we apply).
export function tuneOpus(sdp, { stereo = true, bitrate = 128000 } = {}) {
  const opus = /a=rtpmap:(\d+) opus\/48000\/2/i.exec(sdp)?.[1];
  if (!opus) return sdp;
  const extra = `${stereo ? 'stereo=1;sprop-stereo=1;' : ''}maxaveragebitrate=${bitrate}`;
  const line = new RegExp(`a=fmtp:${opus} ([^\\r\\n]*)`);
  if (line.test(sdp)) return sdp.replace(line, (_, params) => `a=fmtp:${opus} ${params.split(';').filter((p) => p && !/^(stereo|sprop-stereo|maxaveragebitrate)=/.test(p)).concat(extra.split(';')).join(';')}`);
  return sdp.replace(new RegExp(`(a=rtpmap:${opus} opus/48000/2\\r?\\n)`, 'i'), `$1a=fmtp:${opus} ${extra}\r\n`);
}

// ---- Latency time code -----------------------------------------------------------------
// The broadcaster burns the server-synchronised time into the bottom-left corner of every frame
// as 32 black/white blocks; each viewer reads it back from the decoded video and subtracts it
// from its own server-synchronised clock = real camera-canvas-to-screen delay.
// Layout is relative to the frame width, so it survives any resolution change on the way.
export const STAMP_GRID = 56; // block = width / 56
export const STAMP_BITS = 32; // 4 sync + 24 data + 4 checksum
export const STAMP_MOD = 2 ** 24; // ms, wraps every ~4.7 h
const SYNC = [1, 0, 1, 0];
const checksum = (v) => { let sum = 0; for (let n = 0; n < 6; n++) sum += Math.floor(v / 16 ** n) % 16; return sum % 16; };

export function stampBits(ms) {
  const v = ((Math.round(ms) % STAMP_MOD) + STAMP_MOD) % STAMP_MOD;
  const bits = [...SYNC];
  for (let i = 23; i >= 0; i--) bits.push(Math.floor(v / 2 ** i) % 2);
  const c = checksum(v);
  for (let i = 3; i >= 0; i--) bits.push(Math.floor(c / 2 ** i) % 2);
  return bits;
}
// bits: 32 numbers (0/1). Returns the 24-bit time value or null when the code is not valid.
export function decodeStampBits(bits) {
  if (!bits || bits.length !== STAMP_BITS) return null;
  for (let i = 0; i < 4; i++) if (bits[i] !== SYNC[i]) return null;
  let v = 0; for (let i = 4; i < 28; i++) v = v * 2 + bits[i];
  let c = 0; for (let i = 28; i < 32; i++) c = c * 2 + bits[i];
  return checksum(v) === c ? v : null;
}
export function stampBlock(width) { return width / STAMP_GRID; }
export function stampCenter(i, width, height) { const b = stampBlock(width); return { x: (1.5 + i) * b, y: height - 1.5 * b }; }
// Delay in ms between a stamped value and "now" (both server time), or null if implausible.
export function stampDelay(value, nowMs) {
  const d = ((Math.round(nowMs) % STAMP_MOD) - value + STAMP_MOD) % STAMP_MOD;
  return d < 60000 ? d : null;
}
export function drawStamp(g, width, height, ms) {
  const b = stampBlock(width); const y = height - 2 * b;
  g.save(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  g.fillStyle = '#000'; g.fillRect(0.5 * b, y - 0.5 * b, (STAMP_BITS + 1) * b, 2 * b);
  stampBits(ms).forEach((bit, i) => { g.fillStyle = bit ? '#fff' : '#000'; g.fillRect((1 + i) * b, y, b, b); });
  const clock = new Date(ms); const two = (n) => String(n).padStart(2, '0');
  const text = `⏱ ${two(clock.getHours())}:${two(clock.getMinutes())}:${two(clock.getSeconds())}.${String(clock.getMilliseconds()).padStart(3, '0')}`;
  g.font = `bold ${Math.round(b * 1.15)}px ui-monospace, Consolas, monospace`; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.lineWidth = Math.max(2, b / 6); g.strokeStyle = '#000'; g.fillStyle = '#fff';
  g.strokeText(text, b, y - 0.9 * b); g.fillText(text, b, y - 0.9 * b);
  g.restore();
}
// Reads the code from a video element. `scratch` is a reusable canvas.
export function readStamp(video, scratch) {
  const w = video.videoWidth; const h = video.videoHeight;
  if (!w || !h || video.readyState < 2) return null;
  const b = stampBlock(w); const top = Math.max(0, Math.floor(h - 3 * b)); const rows = Math.ceil(h - top);
  scratch.width = w; scratch.height = rows;
  const g = scratch.getContext('2d', { willReadFrequently: true });
  try { g.drawImage(video, 0, top, w, rows, 0, 0, w, rows); } catch { return null; }
  const data = g.getImageData(0, 0, w, rows).data;
  const luma = (x, y) => { const i = (Math.min(rows - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4; return 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]; };
  const bits = [];
  for (let i = 0; i < STAMP_BITS; i++) {
    const { x, y } = stampCenter(i, w, h); const r = Math.max(1, b / 5);
    const avg = (luma(x, y - top) + luma(x - r, y - top) + luma(x + r, y - top) + luma(x, y - top - r) + luma(x, y - top + r)) / 5;
    bits.push(avg > 128 ? 1 : 0);
  }
  return decodeStampBits(bits);
}

// ---- Server clock ----------------------------------------------------------------------
// NTP-style: keep the sample with the smallest round trip. Both broadcaster and viewer use it,
// so their difference does not depend on either computer's own clock being right.
let offset = 0; let bestRtt = Infinity; let synced = false; let clockTimer = null;
export const serverNow = () => Date.now() + offset;
export const clockSynced = () => synced;
export function startClockSync(socket) {
  async function sample() {
    const t0 = Date.now();
    try {
      const { now } = await socket.timeout(3000).emitWithAck('clock');
      const t1 = Date.now(); const rtt = t1 - t0;
      if (typeof now !== 'number') return;
      if (rtt <= bestRtt * 1.5 + 5) { offset = now + rtt / 2 - t1; bestRtt = Math.min(bestRtt, rtt); synced = true; }
    } catch {}
  }
  async function burst() { bestRtt = Infinity; for (let i = 0; i < 6; i++) { await sample(); await new Promise((r) => setTimeout(r, 120)); } }
  clearInterval(clockTimer);
  void burst();
  clockTimer = setInterval(() => { void burst(); }, 30000);
  return () => clearInterval(clockTimer);
}

// ---- Background music ------------------------------------------------------------------
// Three royalty-free loops synthesised in the browser (no files to license or download).
export const MUSIC = [
  { id: 'lofi', icon: '☕', name: 'Lo-fi 放鬆', bpm: 80 },
  { id: 'pop', icon: '🎉', name: '流行節奏', bpm: 112 },
  { id: 'ballad', icon: '🎹', name: '抒情鋼琴（適合唱歌）', bpm: 72 },
];
const midi = (n) => 440 * 2 ** ((n - 69) / 12);
const PROGRESSIONS = {
  lofi: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]], // Fmaj7 Em7 Dm7 Cmaj7
  pop: [[48, 52, 55, 60], [43, 47, 50, 55], [45, 48, 52, 57], [41, 45, 48, 53]], // C G Am F
  ballad: [[48, 52, 55, 60], [45, 48, 52, 57], [41, 45, 48, 53], [43, 47, 50, 55]], // C Am F G
};
function noiseBuffer(ctx) {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = buffer.getChannelData(0);
  let seed = 7; for (let i = 0; i < d.length; i++) { seed = (seed * 16807) % 2147483647; d[i] = (seed / 2147483647) * 2 - 1; }
  return buffer;
}
function tone(ctx, out, { freq, t, dur, type = 'sine', gain = 0.2, attack = 0.01, release = 0.3, cutoff = 0, pan = 0 }) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.setValueAtTime(gain, Math.max(t + attack, t + dur - release)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let node = o;
  if (cutoff) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff; o.connect(f); node = f; }
  const p = ctx.createStereoPanner(); p.pan.value = pan; node.connect(g); g.connect(p); p.connect(out);
  o.start(t); o.stop(t + dur + 0.05);
}
function pluck(ctx, out, { freq, t, gain = 0.18, decay = 1.2, pan = 0 }) {
  // A soft piano-like note: fundamental + two harmonics with exponential decay.
  [[1, 1], [2, 0.35], [3, 0.12]].forEach(([h, a]) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq * h;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * a, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + decay / h);
    const p = ctx.createStereoPanner(); p.pan.value = pan; o.connect(g); g.connect(p); p.connect(out); o.start(t); o.stop(t + decay + 0.05);
  });
}
function drum(ctx, out, noise, kind, t, level = 1) {
  if (kind === 'kick') {
    const o = ctx.createOscillator(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.55 * level, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32); o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.35);
    return;
  }
  const s = ctx.createBufferSource(); s.buffer = noise;
  const f = ctx.createBiquadFilter(); f.type = kind === 'hat' ? 'highpass' : 'bandpass'; f.frequency.value = kind === 'hat' ? 7000 : 1800; f.Q.value = kind === 'hat' ? 0.7 : 0.9;
  const g = ctx.createGain(); const len = kind === 'hat' ? 0.05 : 0.18; g.gain.setValueAtTime((kind === 'hat' ? 0.09 : 0.28) * level, t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.5); s.stop(t + len + 0.02);
}
export function scoreTrack(ctx, out, style) {
  const meta = MUSIC.find((m) => m.id === style) || MUSIC[0];
  const beat = 60 / meta.bpm; const bar = beat * 4; const chords = PROGRESSIONS[meta.id]; const noise = noiseBuffer(ctx);
  const bars = 8;
  for (let b = 0; b < bars; b++) {
    const t0 = b * bar; const chord = chords[b % chords.length];
    if (meta.id === 'lofi') {
      chord.forEach((n, i) => tone(ctx, out, { freq: midi(n), t: t0, dur: bar, type: 'triangle', gain: 0.045, attack: 0.25, release: 0.6, cutoff: 1400, pan: (i - 1.5) * 0.3 }));
      tone(ctx, out, { freq: midi(chord[0] - 12), t: t0, dur: beat * 1.8, gain: 0.16, cutoff: 400 });
      tone(ctx, out, { freq: midi(chord[0] - 12), t: t0 + beat * 2.5, dur: beat * 1.4, gain: 0.13, cutoff: 400 });
      [0, 1.5, 2.5].forEach((x) => drum(ctx, out, noise, 'kick', t0 + x * beat, 0.7));
      [1, 3].forEach((x) => drum(ctx, out, noise, 'snare', t0 + x * beat, 0.6));
      for (let x = 0; x < 8; x++) drum(ctx, out, noise, 'hat', t0 + x * beat / 2 + (x % 2 ? beat * 0.06 : 0), 0.7);
      [2, 1, 3, 2].forEach((k, x) => pluck(ctx, out, { freq: midi(chord[k] + 12), t: t0 + x * beat + beat * 0.5, gain: 0.07, decay: 1.4, pan: 0.25 }));
    } else if (meta.id === 'pop') {
      chord.forEach((n, i) => tone(ctx, out, { freq: midi(n), t: t0, dur: bar, type: 'sawtooth', gain: 0.022, attack: 0.05, release: 0.2, cutoff: 2200, pan: (i - 1.5) * 0.35 }));
      for (let x = 0; x < 8; x++) tone(ctx, out, { freq: midi(chord[0] - 12), t: t0 + x * beat / 2, dur: beat / 2.2, type: 'square', gain: 0.05, cutoff: 500 });
      for (let x = 0; x < 4; x++) drum(ctx, out, noise, 'kick', t0 + x * beat, 0.95);
      [1, 3].forEach((x) => drum(ctx, out, noise, 'snare', t0 + x * beat, 0.9));
      for (let x = 0; x < 8; x++) drum(ctx, out, noise, 'hat', t0 + x * beat / 2, 0.9);
      for (let x = 0; x < 8; x++) pluck(ctx, out, { freq: midi(chord[x % 4] + 12), t: t0 + x * beat / 2, gain: 0.06, decay: 0.5, pan: x % 2 ? 0.4 : -0.4 });
    } else {
      chord.forEach((n) => pluck(ctx, out, { freq: midi(n - 12), t: t0, gain: 0.1, decay: 3.2 }));
      [0, 1, 2, 3, 2, 1, 2, 3].forEach((k, x) => pluck(ctx, out, { freq: midi(chord[k] + (x > 3 ? 12 : 0)), t: t0 + x * beat / 2, gain: 0.08, decay: 2.2, pan: (k - 1.5) * 0.25 }));
      tone(ctx, out, { freq: midi(chord[0] - 24), t: t0, dur: bar, gain: 0.08, attack: 0.1, release: 0.8, cutoff: 300 });
    }
  }
  return bars * bar;
}
// Renders a loop to a WAV blob (plays in an <audio loop> element and mixes into the stream).
export async function renderMusic(style, sampleRate = 44100) {
  const meta = MUSIC.find((m) => m.id === style) || MUSIC[0];
  const seconds = (60 / meta.bpm) * 4 * 8;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sampleRate), sampleRate);
  const master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
  scoreTrack(ctx, master, meta.id);
  const audio = await ctx.startRendering();
  return new Blob([wav(audio)], { type: 'audio/wav' });
}
export function wav(audio) {
  const channels = audio.numberOfChannels; const length = audio.length; const rate = audio.sampleRate;
  const buffer = new ArrayBuffer(44 + length * channels * 2); const view = new DataView(buffer);
  const text = (o, s) => { for (let i = 0; i < s.length; i++) view.setUint8(o + i, s.charCodeAt(i)); };
  text(0, 'RIFF'); view.setUint32(4, 36 + length * channels * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true); view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * 2, true); view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, length * channels * 2, true);
  const data = Array.from({ length: channels }, (_, c) => audio.getChannelData(c));
  let o = 44;
  for (let i = 0; i < length; i++) for (let c = 0; c < channels; c++) { const s = Math.max(-1, Math.min(1, data[c][i])); view.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true); o += 2; }
  return buffer;
}

// ---- Audio mixer -----------------------------------------------------------------------
// mic + background music -> one stereo track for WebRTC. The broadcaster can monitor the
// music in headphones without it being picked up twice.
export function createMixer() {
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  const dest = ctx.createMediaStreamDestination();
  const micGain = ctx.createGain(); micGain.connect(dest);
  const musicGain = ctx.createGain(); musicGain.gain.value = 0.35; musicGain.connect(dest);
  const monitor = ctx.createGain(); monitor.gain.value = 0; musicGain.connect(monitor); monitor.connect(ctx.destination);
  const element = new Audio(); element.loop = true; element.crossOrigin = 'anonymous'; element.preload = 'auto';
  const musicSource = ctx.createMediaElementSource(element); musicSource.connect(musicGain);
  let micSource = null; let micStream = null; let url = '';
  return {
    ctx, track: dest.stream.getAudioTracks()[0], element,
    setMic(stream) { micSource?.disconnect(); micSource = null; micStream = stream; if (stream?.getAudioTracks().length) { micSource = ctx.createMediaStreamSource(stream); micSource.connect(micGain); } },
    get micStream() { return micStream; },
    setMicOn(on) { micGain.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.02); micStream?.getAudioTracks().forEach((track) => { track.enabled = on; }); },
    setMusicVolume(v) { musicGain.gain.setTargetAtTime(Math.max(0, Math.min(1, v)), ctx.currentTime, 0.05); },
    setMonitor(on) { monitor.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.05); },
    async load(blobOrUrl) { if (url) URL.revokeObjectURL(url); url = typeof blobOrUrl === 'string' ? '' : URL.createObjectURL(blobOrUrl); element.src = url || blobOrUrl; },
    async play() { await ctx.resume(); await element.play(); },
    pause() { element.pause(); },
    get playing() { return !element.paused; },
    async resume() { await ctx.resume(); },
    close() { element.pause(); element.removeAttribute('src'); if (url) URL.revokeObjectURL(url); micSource?.disconnect(); void ctx.close(); },
  };
}
