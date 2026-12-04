// MediaMTX runOnReady hook (paths `live` and `guest`).
//
// OBS pushes RTMP(S) with AAC audio, and often with B-frames. Browsers' WebRTC cannot play
// either, so those slots used to fall back to HLS (~3 s). This bridge re-publishes such a slot
// as `<path>-rtc` with Opus audio, copying the video as-is, or re-encoding it without B-frames
// only when the stream has them. Viewers then play `<path>-rtc` over WebRTC; HLS keeps reading
// the original path as the fallback. Nothing changes on the OBS side.
//
// Browser (WHIP) broadcasts already use Opus, so for them the hook just idles until MediaMTX
// stops it. MediaMTX kills this process when the slot goes offline and restarts it if it exits.
//
// env: MTX_PATH, MTX_SOURCE_TYPE, RTSP_PORT (set by MediaMTX); FFMPEG (default `ffmpeg`).
import { spawn } from 'node:child_process';

const path = process.env.MTX_PATH || '';
const source = process.env.MTX_SOURCE_TYPE || '';
const port = process.env.RTSP_PORT || '8554';
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const input = `rtsp://127.0.0.1:${port}/${path}`;
const output = `rtsp://127.0.0.1:${port}/${path}-rtc`;
const log = (...args) => console.log(`[rtc-bridge ${path}]`, ...args);

const idle = () => setInterval(() => {}, 1 << 30);

// Decode ~1.5 s of video and report whether any frame is a B-frame.
export function hasBFrames(text) { return /\btype:B\b/.test(text); }
function probe() {
  return new Promise((resolve) => {
    const child = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-rtsp_transport', 'tcp', '-i', input, '-map', '0:v:0', '-frames:v', '45', '-vf', 'showinfo', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
    let text = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), 10000);
    child.stderr.on('data', (chunk) => { text += chunk; if (hasBFrames(text)) child.kill('SIGKILL'); });
    child.on('close', () => { clearTimeout(timer); resolve(/type:[IPB]\b/.test(text) ? hasBFrames(text) : null); });
    child.on('error', () => { clearTimeout(timer); resolve(null); });
  });
}

export function bridgeArgs({ input, output, reencode }) {
  const video = reencode
    ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-tune', 'zerolatency', '-bf', '0', '-g', '30', '-keyint_min', '30', '-sc_threshold', '0', '-b:v', '2500k', '-maxrate', '3000k', '-bufsize', '1500k', '-pix_fmt', 'yuv420p']
    : ['-c:v', 'copy'];
  return ['-hide_banner', '-nostdin', '-loglevel', 'warning', '-fflags', 'nobuffer', '-flags', 'low_delay', '-rtsp_transport', 'tcp', '-i', input,
    '-map', '0:v:0', '-map', '0:a:0?', ...video,
    '-c:a', 'libopus', '-b:a', '128k', '-ar', '48000', '-ac', '2', '-application', 'lowdelay', '-frame_duration', '20',
    '-f', 'rtsp', '-rtsp_transport', 'tcp', output];
}

async function main() {
  if (!/^(live|guest)$/.test(path) || !/rtmp/i.test(source)) { log('source', source || '(unknown)', 'needs no bridge'); idle(); return; }
  const bframes = await probe();
  const reencode = bframes !== false; // unknown → re-encode, which is always safe for WebRTC
  log(`source ${source}, B-frames ${bframes ?? 'unknown'} → video ${reencode ? 're-encoded' : 'copied'}, audio AAC → Opus`);
  const child = spawn(ffmpeg, bridgeArgs({ input, output, reencode }), { stdio: ['ignore', 'inherit', 'inherit'] });
  for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { child.kill('SIGTERM'); setTimeout(() => process.exit(0), 1000).unref(); });
  child.on('close', (code) => { log('ffmpeg exited', code); process.exit(code || 1); });
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('rtc-bridge.mjs')) void main();
