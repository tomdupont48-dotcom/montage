// Médias via ffmpeg/ffprobe : infos, aperçu léger, planche de vignettes, forme d'onde.
// Les chemins sont toujours passés en arguments (jamais dans une chaîne shell).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { montageDir } = require('./store');

function run(cmd, args, { binary = false } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true });
    const out = []; let err = '';
    p.stdout.on('data', d => out.push(d));
    p.stderr.on('data', d => { err += d; if (err.length > 20000) err = err.slice(-10000); });
    p.on('error', reject);
    p.on('close', code => {
      if (code !== 0) return reject(new Error(`${cmd} a échoué (${code}) : ${err.slice(-1500)}`));
      const buf = Buffer.concat(out);
      resolve(binary ? buf : buf.toString('utf8'));
    });
  });
}

async function probe(file) {
  const json = JSON.parse(await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]));
  const v = json.streams.find(s => s.codec_type === 'video');
  const duration = Number(json.format.duration) || Number(v && v.duration) || 0;
  if (!v) return { duration, fps: 0, width: 0, height: 0, hasAudio: json.streams.some(s => s.codec_type === 'audio') };
  const [a, b] = (v.avg_frame_rate && v.avg_frame_rate !== '0/0' ? v.avg_frame_rate : v.r_frame_rate).split('/').map(Number);
  const fps = Math.round((b ? a / b : a) * 1000) / 1000;
  let rot = 0;
  for (const sd of v.side_data_list || []) if (sd.rotation != null) rot = Number(sd.rotation);
  if (v.tags && v.tags.rotate) rot = Number(v.tags.rotate);
  const swap = Math.abs(rot) % 180 === 90;
  return {
    duration, fps,
    width: swap ? v.height : v.width,
    height: swap ? v.width : v.height,
    hasAudio: json.streams.some(s => s.codec_type === 'audio'),
  };
}

function cacheKey(src) {
  const st = fs.statSync(src);
  return crypto.createHash('sha1').update(`${path.resolve(src)}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16);
}

const pending = new Map();
// Évite de lancer deux fois le même calcul en parallèle.
function once(key, fn) {
  if (!pending.has(key)) pending.set(key, fn().finally(() => pending.delete(key)));
  return pending.get(key);
}

async function ensureProxy(projectDir, src) {
  const out = path.join(montageDir(projectDir), 'cache', `${cacheKey(src)}.mp4`);
  if (fs.existsSync(out)) return out;
  return once(out, async () => {
    const tmp = out.replace(/\.mp4$/, '.part.mp4');
    await run('ffmpeg', ['-y', '-v', 'error', '-i', src,
      '-map', '0:v:0', '-map', '0:a:0?',
      '-vf', "scale='if(gt(iw,ih),960,-2)':'if(gt(iw,ih),-2,960)',format=yuv420p",
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-g', '15',
      '-c:a', 'aac_mf', '-b:a', '128k', '-ac', '2',
      '-movflags', '+faststart', tmp]);
    fs.renameSync(tmp, out);
    return out;
  });
}

const THUMB_H = 96, COLS = 20;

async function ensureThumbs(projectDir, src, { every = 0.5 } = {}) {
  const base = path.join(montageDir(projectDir), 'cache', `${cacheKey(src)}-thumbs-${every}`);
  const jsonFile = `${base}.json`;
  if (fs.existsSync(jsonFile)) return JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  return once(jsonFile, async () => {
    const p = await probe(src);
    const count = Math.max(1, Math.ceil(p.duration / every - 1e-6));
    const w = 2 * Math.round((THUMB_H * (p.width / p.height || 16 / 9)) / 2);
    const cols = Math.min(COLS, count), rows = Math.ceil(count / cols);
    const sprite = `${base}.jpg`;
    await run('ffmpeg', ['-y', '-v', 'error', '-i', src, '-an',
      '-vf', `fps=1/${every},scale=${w}:${THUMB_H},tile=${cols}x${rows}`,
      '-frames:v', '1', '-q:v', '5', sprite]);
    const info = { sprite, every, count, w, h: THUMB_H, cols, rows };
    fs.writeFileSync(jsonFile, JSON.stringify(info));
    return info;
  });
}

async function ensureWaveform(projectDir, src) {
  const jsonFile = path.join(montageDir(projectDir), 'cache', `${cacheKey(src)}-wave.json`);
  if (fs.existsSync(jsonFile)) return JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  return once(jsonFile, async () => {
    const p = await probe(src);
    let peaks = [];
    if (p.hasAudio) {
      const buf = await run('ffmpeg', ['-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { binary: true });
      const n = Math.floor(buf.length / 2), step = 80; // 10 ms à 8 kHz
      for (let i = 0; i < n; i += step) {
        let m = 0;
        for (let j = i; j < Math.min(n, i + step); j++) { const s = Math.abs(buf.readInt16LE(j * 2)); if (s > m) m = s; }
        peaks.push(m);
      }
      const max = peaks.reduce((a, b) => (b > a ? b : a), 1);
      peaks = peaks.map(v => Math.round((v / max) * 1000) / 1000);
    }
    fs.writeFileSync(jsonFile, JSON.stringify(peaks));
    return peaks;
  });
}

module.exports = { probe, ensureProxy, ensureThumbs, ensureWaveform, run };
