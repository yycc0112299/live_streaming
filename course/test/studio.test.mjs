import test from 'node:test';
import assert from 'node:assert/strict';
import { FILTERS, MUSIC, STAMP_BITS, STAMP_MOD, decodeStampBits, playbackMode, whepPath, stampBits, stampCenter, stampDelay, tuneOpus, wav } from '../src/studio.js';
import { cameraCanvasSize } from '../src/compositor.js';

test('the latency time code round-trips and rejects damaged frames', () => {
  for (const ms of [0, 1, 999, 123456789, Date.UTC(2026, 11, 14, 9, 30, 0, 417)]) {
    const bits = stampBits(ms);
    assert.equal(bits.length, STAMP_BITS);
    assert.equal(decodeStampBits(bits), ms % STAMP_MOD);
  }
  const bits = stampBits(424242);
  for (const i of [0, 5, 20, 30]) { const broken = [...bits]; broken[i] ^= 1; assert.equal(decodeStampBits(broken), null, `bit ${i}`); }
  assert.equal(decodeStampBits(bits.slice(1)), null);
});

test('delay is computed across the 24-bit wrap and implausible values are ignored', () => {
  const sent = STAMP_MOD - 200; // 200 ms before the wrap
  assert.equal(stampDelay(sent % STAMP_MOD, STAMP_MOD * 3 + 150), 350);
  assert.equal(stampDelay(1000, 1420), 420);
  assert.equal(stampDelay(1000, 1000 + 90000), null);
});

test('time-code blocks scale with the frame, so a downscaled stream still decodes', () => {
  const full = stampCenter(31, 1280, 720); const half = stampCenter(31, 640, 360);
  assert.equal(half.x * 2, full.x); assert.equal(half.y * 2, full.y);
  assert.ok(full.x < 1280 && full.y < 720 && full.y > 680);
});

test('WebRTC playback is used unless the slot carries AAC (OBS/RTMP) or the viewer chose HLS', () => {
  assert.equal(playbackMode('auto', ['H264', 'Opus']), 'webrtc');
  assert.equal(playbackMode('auto', ['H264', 'MPEG-4 Audio']), 'hls');
  assert.equal(playbackMode('auto', []), 'webrtc');
  assert.equal(playbackMode('hls', ['H264', 'Opus']), 'hls');
  assert.equal(playbackMode('auto', ['H264', 'Opus'], true), 'hls');
  // OBS (AAC) slot bridged to Opus by the server: WebRTC on `<path>-rtc`; the user's HLS choice and a fallback still win.
  assert.equal(playbackMode('auto', ['H264', 'MPEG-4 Audio'], false, true), 'webrtc');
  assert.equal(playbackMode('auto', ['H264', 'MPEG-4 Audio'], true, true), 'hls');
  assert.equal(playbackMode('hls', ['H264', 'MPEG-4 Audio'], false, true), 'hls');
  assert.equal(whepPath('live', { rtc: true }), 'live-rtc');
  assert.equal(whepPath('guest', { tracks: ['H264', 'Opus'] }), 'guest');
  assert.equal(whepPath('live', undefined), 'live');
});

test('Opus answer is tuned for music: stereo and 128 kbit/s, existing parameters kept', () => {
  const answer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1;stereo=0\r\n';
  const tuned = tuneOpus(answer, { bitrate: 128000 });
  assert.match(tuned, /a=fmtp:111 minptime=10;useinbandfec=1;stereo=1;sprop-stereo=1;maxaveragebitrate=128000\r\n/);
  const bare = tuneOpus('a=rtpmap:96 opus/48000/2\r\n', { stereo: false, bitrate: 64000 });
  assert.match(bare, /a=fmtp:96 maxaveragebitrate=64000/);
  assert.equal(tuneOpus('a=rtpmap:0 PCMU/8000\r\n'), 'a=rtpmap:0 PCMU/8000\r\n');
});

test('filters and music lists are complete, and phone canvases keep the camera orientation', () => {
  assert.equal(new Set(FILTERS.map((f) => f.id)).size, FILTERS.length);
  assert.ok(FILTERS.length >= 8 && FILTERS[0].id === 'none');
  assert.deepEqual(MUSIC.map((m) => m.id), ['lofi', 'pop', 'ballad']);
  assert.deepEqual(cameraCanvasSize(720, 1280), { width: 720, height: 1280 });
  assert.deepEqual(cameraCanvasSize(1920, 1080), { width: 1280, height: 720 });
  assert.equal(cameraCanvasSize(0, 0), null);
});

test('WAV encoder writes a valid 16-bit stereo header', () => {
  const data = [new Float32Array([0, 1, -1]), new Float32Array([0.5, -0.5, 0])];
  const bytes = new DataView(wav({ numberOfChannels: 2, length: 3, sampleRate: 44100, getChannelData: (c) => data[c] }));
  const text = (o) => String.fromCharCode(...[0, 1, 2, 3].map((i) => bytes.getUint8(o + i)));
  assert.equal(text(0), 'RIFF'); assert.equal(text(8), 'WAVE'); assert.equal(bytes.getUint16(22, true), 2); assert.equal(bytes.getUint32(24, true), 44100);
  assert.equal(bytes.getUint32(40, true), 12); assert.equal(bytes.getInt16(46, true), 16383); assert.equal(bytes.getInt16(48, true), 32767);
});

test('OBS bridge copies B-frame-free video and re-encodes only when B-frames are present', async () => {
  const { bridgeArgs, hasBFrames } = await import('../scripts/rtc-bridge.mjs');
  const copy = bridgeArgs({ input: 'rtsp://127.0.0.1:8554/live', output: 'rtsp://127.0.0.1:8554/live-rtc', reencode: false });
  assert.deepEqual(copy.slice(copy.indexOf('-c:v'), copy.indexOf('-c:v') + 2), ['-c:v', 'copy']);
  assert.equal(copy[copy.indexOf('-c:a') + 1], 'libopus');
  assert.equal(copy.at(-1), 'rtsp://127.0.0.1:8554/live-rtc');
  const encode = bridgeArgs({ input: 'a', output: 'b', reencode: true });
  assert.equal(encode[encode.indexOf('-c:v') + 1], 'libx264');
  assert.equal(encode[encode.indexOf('-bf') + 1], '0');
  assert.equal(hasBFrames('n:  3 pts:3000 type:B checksum'), true);
  assert.equal(hasBFrames('n:  0 type:I n: 1 type:P'), false);
});
