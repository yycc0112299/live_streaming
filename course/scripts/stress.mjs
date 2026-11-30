// Stress test for the live site: many viewers on Socket.IO, chatters sending messages, and HLS
// downloaders pulling the live stream, all at once. Prints and saves a JSON summary.
//   node scripts/stress.mjs --url https://host/group9/ --viewers 200 --chatters 20 --hls 30 --duration 60 --path live
// Chat messages start with "[stress]" so they can be removed afterwards
// (UPDATE messages SET deleted=1 WHERE text LIKE '[stress]%').
import { io } from 'socket.io-client';
import { writeFileSync } from 'node:fs';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const url = arg('url', 'http://127.0.0.1:4180/');
const viewers = Number(arg('viewers', 100)); const chatters = Number(arg('chatters', 10)); const hlsClients = Number(arg('hls', 10));
const duration = Number(arg('duration', 60)) * 1000; const slot = arg('path', 'live'); const out = arg('out', '');
const base = new URL(url); const socketPath = `${base.pathname.replace(/\/$/, '')}/socket.io`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (values, p) => { if (!values.length) return null; const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };
const stats = (values) => ({ n: values.length, p50: pct(values, 50), p95: pct(values, 95), max: values.length ? Math.max(...values) : null });
const r = { url, startedAt: new Date().toISOString(), config: { viewers, chatters, hlsClients, durationSeconds: duration / 1000, slot },
  sockets: { ok: 0, failed: 0, disconnects: 0, connectMs: [] }, chat: { sent: 0, acked: 0, rejected: 0, received: 0, latencyMs: [], errors: {} },
  hls: { requests: 0, ok: 0, failed: 0, bytes: 0, fetchMs: [], segments: 0, errors: {} }, status: [] };
const sockets = [];

function connect(extraHeaders) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const socket = io(base.origin, { path: socketPath, transports: ['websocket'], reconnection: false, timeout: 20000, extraHeaders });
    socket.once('connect', () => { r.sockets.ok++; r.sockets.connectMs.push(Date.now() - t0); resolve(socket); });
    socket.once('connect_error', () => { r.sockets.failed++; resolve(null); });
    socket.on('disconnect', (reason) => { if (reason !== 'io client disconnect') r.sockets.disconnects++; });
    sockets.push(socket);
  });
}

// 1. Viewers: plain connections that receive state, chat and gifts like a real page.
const observer = await connect();
const pending = new Map();
observer?.on('chat', (message) => { const sent = pending.get(message.text); if (sent) { r.chat.received++; r.chat.latencyMs.push(Date.now() - sent); pending.delete(message.text); } });
for (let i = 0; i < viewers; i += 20) await Promise.all(Array.from({ length: Math.min(20, viewers - i) }, () => connect()));
console.log(`viewers connected ${r.sockets.ok}/${viewers + 1}`);

// 2. Chatters: guest accounts created one by one (the server limits parallel sign-ups).
const chatSockets = [];
for (let i = 0; i < chatters; i++) {
  try {
    const res = await fetch(new URL('api/account/guest', url), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const cookie = /group9_session=[a-f0-9]{64}/.exec(res.headers.get('set-cookie') || '')?.[0];
    if (!res.ok || !cookie) { r.chat.errors[`signup ${res.status}`] = (r.chat.errors[`signup ${res.status}`] || 0) + 1; continue; }
    const socket = await connect({ Cookie: cookie }); if (socket) chatSockets.push(socket);
  } catch (error) { r.chat.errors[error.message] = (r.chat.errors[error.message] || 0) + 1; }
}
console.log(`chatters ready ${chatSockets.length}/${chatters}`);

// 3. HLS downloaders: playlist -> newest part/segment, every second, like hls.js does.
async function timed(path) {
  const t0 = Date.now(); r.hls.requests++;
  try { const res = await fetch(new URL(path, url), { signal: AbortSignal.timeout(10000) }); const body = Buffer.from(await res.arrayBuffer()); if (!res.ok) throw new Error(`HTTP ${res.status} ${path.split('/').pop().split('?')[0].replace(/[0-9a-f]{8,}/g, '…')}`); r.hls.ok++; r.hls.bytes += body.length; r.hls.fetchMs.push(Date.now() - t0); return body.toString('latin1'); }
  catch (error) { r.hls.failed++; const key = String(error.message).slice(0, 60); r.hls.errors[key] = (r.hls.errors[key] || 0) + 1; return null; }
}
const stopAt = Date.now() + duration;
async function hlsLoop() {
  while (Date.now() < stopAt) {
    const master = await timed(`hls/${slot}/index.m3u8`);
    const variant = master && master.split('\n').find((line) => line && !line.startsWith('#'))?.trim();
    const playlist = variant ? await timed(`hls/${slot}/${variant}`) : null;
    const lines = playlist ? playlist.split('\n') : [];
    const part = lines.reverse().find((line) => line.startsWith('#EXT-X-PART:'))?.match(/URI="([^"]+)"/)?.[1] || lines.find((line) => line && !line.startsWith('#'))?.trim();
    if (part) { if (await timed(`hls/${slot}/${part}`)) r.hls.segments++; }
    await sleep(1000);
  }
}
async function chatLoop(socket, index) {
  await sleep(index * 300);
  let n = 0;
  while (Date.now() < stopAt) {
    const text = `[stress] ${index}-${n++} ${Math.random().toString(36).slice(2, 7)}`;
    pending.set(text, Date.now()); r.chat.sent++;
    const result = await socket.timeout(10000).emitWithAck('chat', text).catch(() => ({ error: 'timeout' }));
    if (result?.error) { r.chat.rejected++; r.chat.errors[result.error] = (r.chat.errors[result.error] || 0) + 1; pending.delete(text); } else r.chat.acked++;
    await sleep(6000);
  }
}
async function statusLoop() {
  while (Date.now() < stopAt) {
    try { const s = await (await fetch(new URL('api/status', url))).json(); r.status.push({ t: Math.round((Date.now() - (stopAt - duration)) / 1000), viewers: s.viewers, live: s.sources?.[slot]?.live ?? null }); } catch {}
    await sleep(5000);
  }
}
await Promise.all([...Array.from({ length: hlsClients }, hlsLoop), ...chatSockets.map(chatLoop), statusLoop()]);
await sleep(2000);
for (const socket of sockets) socket.disconnect();
const summary = {
  ...r, finishedAt: new Date().toISOString(),
  sockets: { ...r.sockets, connectMs: stats(r.sockets.connectMs) },
  chat: { ...r.chat, latencyMs: stats(r.chat.latencyMs) },
  hls: { ...r.hls, fetchMs: stats(r.hls.fetchMs), megabytes: +(r.hls.bytes / 1048576).toFixed(1), mbps: +((r.hls.bytes * 8) / (duration / 1000) / 1e6).toFixed(2) },
  peakViewersReported: Math.max(0, ...r.status.map((s) => s.viewers || 0)),
};
console.log(JSON.stringify({ sockets: summary.sockets, chat: { ...summary.chat, errors: summary.chat.errors }, hls: summary.hls, peakViewersReported: summary.peakViewersReported }, null, 2));
if (out) writeFileSync(out, JSON.stringify(summary, null, 2));
process.exit(0);
