const { contextBridge, ipcRenderer } = require('electron');
const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('montage', {
  chooseFolder: () => inv('choose-folder'),
  lastProject: () => inv('last-project'),
  openProject: dir => inv('open-project', dir),
  chooseRender: (dir, file) => inv('choose-render', dir, file),
  getMedia: (dir, file) => inv('get-media', dir, file),
  rushThumb: (dir, file) => inv('rush-thumb', dir, file),
  addNote: (dir, note) => inv('add-note', dir, note),
  updateNote: (dir, id, patch) => inv('update-note', dir, id, patch),
  deleteNote: (dir, id) => inv('delete-note', dir, id),
  listNotes: dir => inv('list-notes', dir),
  startJob: (dir, opts) => inv('start-job', dir, opts),
  stopJob: dir => inv('stop-job', dir),
  noteVerdict: (dir, id, v) => inv('note-verdict', dir, id, v),
  openLog: p => inv('open-log', p),
  reveal: p => inv('reveal', p),
  onJobLog: cb => ipcRenderer.on('job-log', (_e, dir, s) => cb(dir, s)),
  onJobDone: cb => ipcRenderer.on('job-done', (_e, dir, r) => cb(dir, r)),
});
