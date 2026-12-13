const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startFake } = require('./fake-ollama');
const { chat, loadHistory, versClaude } = require('../lib/ia/chat');
const memoire = require('../lib/ia/memoire');
const store = require('../lib/store');

function setup() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-'));
  fs.mkdirSync(path.join(d, 'assets'));
  fs.copyFileSync(path.join(__dirname, 'data/timeline-louvre.json'), path.join(d, 'assets', 'timeline.json'));
  return { d, iaDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ia-')) };
}
async function withFake(reply, fn) {
  const f = await startFake({ reply });
  try { return await fn(f); } finally { await f.close(); }
}
const settings = f => ({ actif: true, base: f.base, modele: 'qwen3:8b' });

test('« retiens que… » → souvenir créé, réponse, historique', () => withFake(
  { reponse: "C'est noté.", memoire: [{ action: 'ajouter', description: 'Le pop toujours discret', type: 'gout', pourquoi: 'trop fort', comment: 'gain -16' }], notes: [], claude: false },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'retiens que le pop doit être discret', tVideo: 3, version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(r.reponse, "C'est noté.");
    assert.strictEqual(r.memoire.length, 1);
    assert.strictEqual(memoire.listMemoire(iaDir)[0].description, 'Le pop toujours discret');
    const h = loadHistory(d);
    assert.deepStrictEqual(h.map(x => x.role), ['tom', 'ia']);
    const sys = f.requests.find(q => q.url === '/api/chat').body.messages[0].content;
    assert.match(sys, /retenir/i);
    const user = f.requests.find(q => q.url === '/api/chat').body.messages[1].content;
    assert.match(user, /t = 3,00/); assert.match(user, /voleurs/);
  }));

test('modifier et effacer un souvenir', () => withFake(
  j => /efface/.test(j.messages[1].content)
    ? { reponse: 'Effacé.', memoire: [{ action: 'effacer', name: 'pop-discret' }] }
    : { reponse: 'Modifié.', memoire: [{ action: 'modifier', name: 'pop-discret', description: 'pop très discret', type: 'gout' }] },
  async f => {
    const { d, iaDir } = setup();
    memoire.saveMemoire(iaDir, { name: 'pop-discret', description: 'pop discret', type: 'gout' });
    await chat({ projectDir: d, iaDir, message: 'le pop encore plus discret', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(memoire.listMemoire(iaDir)[0].description, 'pop très discret');
    assert.match(f.requests.find(q => q.url === '/api/chat').body.messages[0].content, /pop-discret/);
    await chat({ projectDir: d, iaDir, message: 'efface ce souvenir', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(memoire.listMemoire(iaDir).length, 0);
  }));

test('demande de modif → note posée sur la version ; note hors vidéo refusée', () => withFake(
  { reponse: 'Je le fais.', notes: [{ start: 3, end: null, texte: 'zoom plus fort' }, { start: 99, texte: 'hors vidéo' }, { start: null, texte: 'musique plus douce' }] },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'zoome plus fort à 3 s', version: 2, duration: 30, settings: settings(f) });
    const notes = store.loadNotes(d);
    assert.deepStrictEqual(notes.map(n => [n.start, n.text, n.version, n.state]), [[3, 'zoom plus fort', 2, 'a_faire'], [null, 'musique plus douce', 2, 'a_faire']]);
    assert.strictEqual(r.notes.length, 2);
    assert.strictEqual(r.refusees.length, 1);
  }));

test('réponse illisible → erreur claire, rien appliqué', () => withFake('pas du json du tout',
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'retiens X', version: 1, duration: 30, settings: settings(f) });
    assert.match(r.erreur, /compris/);
    assert.deepStrictEqual(memoire.listMemoire(iaDir), []);
    assert.deepStrictEqual(store.loadNotes(d), []);
  }));

test('champs faux ignorés un par un (souvenir sans description, note sans texte)', () => withFake(
  { reponse: 42, memoire: [{ action: 'ajouter' }, 'x', { action: 'effacer', name: '../x' }], notes: [{ start: 2 }], claude: 'oui' },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'bonjour', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(typeof r.reponse, 'string');
    assert.deepStrictEqual(memoire.listMemoire(iaDir), []);
    assert.deepStrictEqual(store.loadNotes(d), []);
    assert.strictEqual(r.claude, false);
  }));

test('IA coupée → aucune requête ; Ollama éteint → message', async () => {
  const f = await startFake({ reply: {} });
  try {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'salut', version: 1, duration: 30, settings: { ...settings(f), actif: false } });
    assert.match(r.erreur, /coupée/); assert.strictEqual(f.requests.length, 0);
  } finally { await f.close(); }
  const { d, iaDir } = setup();
  const r = await chat({ projectDir: d, iaDir, message: 'salut', version: 1, duration: 30, settings: { actif: true, base: 'http://127.0.0.1:9', modele: 'qwen3:8b' } });
  assert.match(r.erreur, /Ollama/);
});

test('l’historique récent est relu ; proposer Claude ; envoyer à Claude pose une note pour lui', () => withFake(
  { reponse: 'Ça, je ne sais pas faire : je peux le passer à Claude.', claude: true },
  async f => {
    const { d, iaDir } = setup();
    await chat({ projectDir: d, iaDir, message: 'premier message', version: 1, duration: 30, settings: settings(f) });
    const r = await chat({ projectDir: d, iaDir, message: 'fais une carte animée', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(r.claude, true);
    const user = f.requests.filter(q => q.url === '/api/chat')[1].body.messages[1].content;
    assert.match(user, /premier message/);
    const n = versClaude(d, { texte: 'fais une carte animée', version: 1 });
    assert.strictEqual(store.loadNotes(d)[0].demandeClaude, true);
    assert.strictEqual(n.start, null);
  }));
