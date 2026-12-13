// Mémoire de l'IA locale, au format de celle de Claude : un fichier .md par fait, et un sommaire.
// Tom lui dit « retiens que… » ; l'appli écrit (l'IA ne fait que proposer).
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const TYPES = ['gout', 'consigne', 'projet', 'reference'];
const TYPE_LABEL = { gout: 'goût', consigne: 'consigne', projet: 'projet', reference: 'référence' };
const dirOf = iaDir => path.join(iaDir, 'memoire');
const CLAUDE_MEMORY = () => process.env.MONTAGE_CLAUDE_MEMORY || path.join(os.homedir(), '.claude', 'projects', 'C--Users-FlowUP-Desktop-video-tiktok', 'memory');

const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
const oneLine = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

function parse(text) {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  if (!m) return null;
  const head = {};
  for (const line of m[1].split('\n')) { const k = /^\s*([a-z_]+):\s*(.*)$/.exec(line); if (k) head[k[1]] = k[2]; }
  const body = m[2];
  const part = label => { const r = new RegExp(`\\*\\*${label}\\s*:\\*\\*\\s*(.*)`).exec(body); return r ? r[1].trim() : ''; };
  return { head, body, pourquoi: part('Pourquoi'), comment: part("Comment l'appliquer") };
}

function listMemoire(iaDir) {
  let files = [];
  try { files = fs.readdirSync(dirOf(iaDir)).filter(f => f.endsWith('.md') && f !== 'MEMOIRE.md').sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      const p = parse(fs.readFileSync(path.join(dirOf(iaDir), f), 'utf8'));
      if (!p) continue;
      out.push({ name: f.replace(/\.md$/, ''), description: p.head.description || '', type: TYPES.includes(p.head.type) ? p.head.type : 'consigne',
        pourquoi: p.pourquoi, comment: p.comment, date: p.head.date || null, file: path.join(dirOf(iaDir), f) });
    } catch {}
  }
  return out;
}

function writeIndex(iaDir) {
  const l = listMemoire(iaDir);
  const lines = ['# Mémoire de l\'IA locale', '', 'Ce que Tom lui a demandé de retenir. Un fichier par souvenir.', '',
    ...l.map(x => `- [${x.description}](${x.name}.md) — ${TYPE_LABEL[x.type]}`)];
  fs.writeFileSync(path.join(dirOf(iaDir), 'MEMOIRE.md'), lines.join('\n') + '\n');
}

function saveMemoire(iaDir, { name, description, type = 'consigne', pourquoi = '', comment = '' } = {}) {
  const desc = oneLine(description);
  if (!desc) throw new Error('description manquante');
  let n = slug(name) || slug(desc) || 'souvenir';
  if (n === 'memoire') n = 'memoire-1';   // « MEMOIRE.md » est le sommaire (même fichier sous Windows)
  const t = TYPES.includes(type) ? type : 'consigne';
  fs.mkdirSync(dirOf(iaDir), { recursive: true });
  const body = [`---`, `name: ${n}`, `description: ${desc}`, `type: ${t}`, `date: ${new Date().toISOString().slice(0, 10)}`, `---`, '',
    desc, '', `**Pourquoi :** ${oneLine(pourquoi)}`, `**Comment l'appliquer :** ${oneLine(comment)}`, ''].join('\n');
  fs.writeFileSync(path.join(dirOf(iaDir), n + '.md'), body);
  writeIndex(iaDir);
  return n;
}

function deleteMemoire(iaDir, name) {
  const n = slug(name);
  if (!n || n !== String(name) || n === 'memoire') return false;
  const f = path.join(dirOf(iaDir), n + '.md');
  if (!fs.existsSync(f)) return false;
  fs.rmSync(f);
  writeIndex(iaDir);
  return true;
}

// Texte montré au modèle : les souvenirs, les plus récents d'abord.
function memoireText(iaDir, max = 40) {
  const l = listMemoire(iaDir).sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, max);
  return l.map(x => `- [${x.name}] (${TYPE_LABEL[x.type]}) ${x.description}${x.comment ? ` — à faire : ${x.comment}` : ''}`).join('\n');
}

// Les goûts de Tom que Claude a retenus (souvenirs « feedback » de sa mémoire), en lecture seule.
function claudeGouts(dir = CLAUDE_MEMORY()) {
  let files = [];
  try { files = fs.readdirSync(dir).filter(f => f.endsWith('.md') && f !== 'MEMORY.md'); } catch { return []; }
  const out = [];
  for (const f of files) {
    try {
      const text = fs.readFileSync(path.join(dir, f), 'utf8');
      const p = parse(text);
      if (p && /^\s*type:\s*feedback\s*$/m.test(text) && p.head.description) out.push(p.head.description.replace(/^["']|["']$/g, ''));
    } catch {}
  }
  return out;
}

// Nom libre : jamais celui d'un souvenir existant (suffixe après la coupe à 60 caractères).
function freeName(iaDir, wanted) {
  const base = (slug(wanted) || 'souvenir').slice(0, 55).replace(/-+$/, '');
  const taken = new Set(listMemoire(iaDir).map(x => x.name).concat(['memoire']));
  if (!taken.has(base)) return base;
  let i = 2; while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

module.exports = { freeName, listMemoire, saveMemoire, deleteMemoire, memoireText, claudeGouts, slug, TYPES };
