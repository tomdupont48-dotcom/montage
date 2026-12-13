// Fabrique de petites vidéos de test avec ffmpeg.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function makeFixture({ rotate = 0, name = 'clip.mov', dur = 3 } = {}) {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'montage-fx-')), 'dossier é avec espaces');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  // -display_rotation est une option d'entrée : on encode d'abord, puis on pose la rotation.
  const plain = path.join(dir, 'plain_' + name);
  const enc = spawnSync('ffmpeg', ['-y', '-v', 'error',
    '-f', 'lavfi', '-i', `testsrc=size=320x180:rate=30:duration=${dur}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${dur}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', '-shortest', rotate ? plain : file]);
  if (enc.status !== 0) throw new Error(String(enc.stderr));
  if (rotate) {
    const r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-display_rotation', String(rotate), '-i', plain, '-c', 'copy', file]);
    if (r.status !== 0) throw new Error(String(r.stderr));
    fs.unlinkSync(plain);
  }
  return { dir: path.dirname(dir), projectDir: dir, file };
}

module.exports = { makeFixture };
