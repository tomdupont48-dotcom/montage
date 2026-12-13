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
const isMem = j => /Tu gères la mémoire/.test(j.messages[0].content);

test('« retiens que… » → souvenir créé (appel dédié), réponse honnête, historique', () => withFake(
  j => isMem(j) ? { action: 'ajouter', name: 'pop', description: 'Le pop toujours discret', type: 'gout', pourquoi: 'trop fort', comment: 'gain -16' } : { reponse: 'x' },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'retiens que le pop doit être discret', tVideo: 3, version: 1, duration: 30, settings: settings(f) });
    assert.match(r.reponse, /noté : Le pop toujours discret/);
    assert.strictEqual(r.memoire.length, 1);
    assert.strictEqual(memoire.listMemoire(iaDir)[0].description, 'Le pop toujours discret');
    const h = loadHistory(d);
    assert.deepStrictEqual(h.map(x => x.role), ['tom', 'ia']);
    assert.strictEqual(f.requests.filter(q => q.url === '/api/chat').length, 1);
  }));

test('message de montage : instant regardé et transcription envoyés', () => withFake({ reponse: 'Je pose la note.', notes: [] },
  async f => {
    const { d, iaDir } = setup();
    await chat({ projectDir: d, iaDir, message: 'zoome ici', tVideo: 3, version: 1, duration: 30, settings: settings(f) });
    const user = f.requests.find(q => q.url === '/api/chat').body.messages[1].content;
    assert.match(user, /t = 3,00/); assert.match(user, /voleurs/);
  }));

test('« qu’est-ce que tu as retenu ? » → sa vraie mémoire, sans appel au modèle', () => withFake({ reponse: 'invention' },
  async f => {
    const { d, iaDir } = setup();
    memoire.saveMemoire(iaDir, { description: 'Pop discret', type: 'gout' });
    const r = await chat({ projectDir: d, iaDir, message: "qu'est-ce que tu as retenu sur moi ?", version: 1, duration: 30, settings: settings(f) });
    assert.match(r.reponse, /Pop discret/); assert.strictEqual(f.requests.length, 0);
  }));

test('modifier et effacer un souvenir', () => withFake(
  j => /oublie/.test(j.messages[1].content)
    ? { action: 'effacer', name: 'pop-discret' }
    : /x-inconnu/.test(j.messages[1].content) ? { action: 'modifier', name: 'nexistepas', description: 'accroche en 2 lignes', type: 'consigne' }
    : { action: 'modifier', name: 'pop-discret', description: 'pop très discret', type: 'gout' },
  async f => {
    const { d, iaDir } = setup();
    memoire.saveMemoire(iaDir, { name: 'pop-discret', description: 'pop discret', type: 'gout' });
    await chat({ projectDir: d, iaDir, message: 'retiens : le pop encore plus discret', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(memoire.listMemoire(iaDir)[0].description, 'pop très discret');
    assert.match(f.requests.find(q => q.url === '/api/chat').body.messages[0].content, /pop-discret/);
    const r = await chat({ projectDir: d, iaDir, message: 'retiens x-inconnu', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(r.memoire[0].action, 'ajouter');   // « modifier » un souvenir qui n'existe pas → ajouté
    assert.strictEqual(memoire.listMemoire(iaDir).length, 2);
    await chat({ projectDir: d, iaDir, message: 'oublie le pop', version: 1, duration: 30, settings: settings(f) });
    assert.deepStrictEqual(memoire.listMemoire(iaDir).map(x => x.description), ['accroche en 2 lignes']);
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
  j => isMem(j) ? { action: 'effacer', name: '../x' } : { reponse: 42, notes: [{ start: 2 }, 'x'], claude: 'oui' },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'oublie tout ça', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(typeof r.reponse, 'string');
    assert.deepStrictEqual(r.memoire, []);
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

test('un souvenir renvoyé à l’identique n’est ni réécrit ni annoncé', () => withFake(
  j => isMem(j) ? { action: 'modifier', name: 'pop', description: 'pop discret', type: 'gout' } : { reponse: "Rien à changer, c'est déjà comme ça.", notes: [] },
  async f => {
    const { d, iaDir } = setup();
    memoire.saveMemoire(iaDir, { name: 'pop', description: 'pop discret', type: 'gout' });
    const r = await chat({ projectDir: d, iaDir, message: 'retiens que le pop doit être discret', version: 1, duration: 30, settings: settings(f) });
    assert.deepStrictEqual(r.memoire, []);
    assert.doesNotMatch(r.reponse, /noté/);
  }));

test('elle dit « c’est fait » sans rien poser → corrigé, elle ne ment pas', () => withFake(
  { reponse: 'Ok, je fais une carte animée de Paris.', notes: [], claude: false },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: 'fais une carte animée de Paris', version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(store.loadNotes(d).length, 1);
    assert.strictEqual(store.loadNotes(d)[0].text, 'fais une carte animée de Paris');
    assert.strictEqual(r.notes.length, 1);
  }));

test('« retiens dans ta mémoire… » enregistre (pas pris pour une question)', () => withFake(
  j => isMem(j) ? { action: 'ajouter', name: 'creme', description: 'Couleur crème', type: 'gout' } : { reponse: 'x' },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: "retiens dans ta mémoire que j'aime le crème", version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(r.memoire.length, 1);
    assert.strictEqual(memoire.listMemoire(iaDir).length, 1);
  }));

test('« à partir de maintenant… » est bien une phrase de mémoire', () => withFake(
  j => isMem(j) ? { action: 'ajouter', name: 'accroche', description: 'Accroche en 2 lignes', type: 'consigne' } : { reponse: 'x' },
  async f => {
    const { d, iaDir } = setup();
    const r = await chat({ projectDir: d, iaDir, message: "à partir de maintenant mets l'accroche en deux lignes", version: 1, duration: 30, settings: settings(f) });
    assert.strictEqual(r.memoire.length, 1);
  }));

test('un nouveau souvenir n’écrase jamais un souvenir existant', () => {
  const { iaDir } = setup();
  return withFake(j => isMem(j) ? { action: 'ajouter', name: 'a', description: 'D' + Math.random(), type: 'gout' } : { reponse: 'x' }, async f => {
    const { d } = setup();
    const say = () => chat({ projectDir: d, iaDir, message: 'retiens ça', version: 1, duration: 30, settings: settings(f) });
    await say(); memoire.saveMemoire(iaDir, { name: 'b', description: 'b', type: 'gout' }); await say(); await say();
    memoire.deleteMemoire(iaDir, 'b'); await say();
    assert.strictEqual(memoire.listMemoire(iaDir).length, 4);
  });
});
