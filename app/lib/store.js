// Stockage des notes dans <projet>/.montage/notes.json (écriture atomique).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function montageDir(projectDir) {
  const dir = path.join(projectDir, '.montage');
  for (const sub of ['cache', 'versions', 'logs']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
  return dir;
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
}

function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

const notesFile = d => path.join(montageDir(d), 'notes.json');

function loadNotes(projectDir) {
  return readJson(notesFile(projectDir), []);
}

function addNote(projectDir, { version = null, start = null, end = null, text }) {
  const now = new Date().toISOString();
  const note = { id: crypto.randomUUID(), version, start, end, text, state: 'a_faire', question: null, answer: null, createdAt: now, updatedAt: now };
  const notes = loadNotes(projectDir);
  notes.push(note);
  writeJson(notesFile(projectDir), notes);
  return note;
}

function updateNote(projectDir, id, patch) {
  const notes = loadNotes(projectDir);
  const i = notes.findIndex(n => n.id === id);
  if (i < 0) throw new Error(`note inconnue : ${id}`);
  const { id: _ignored, ...rest } = patch;
  notes[i] = { ...notes[i], ...rest, updatedAt: new Date().toISOString() };
  writeJson(notesFile(projectDir), notes);
  return notes[i];
}

function deleteNote(projectDir, id) {
  writeJson(notesFile(projectDir), loadNotes(projectDir).filter(n => n.id !== id));
}

module.exports = { montageDir, readJson, writeJson, loadNotes, addNote, updateNote, deleteNote };
