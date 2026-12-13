# Appli « Montage » : plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un logiciel Windows (Electron) où Tom ouvre un dossier de projet, vise un instant ou un passage sur la timeline de la vidéo montée, y écrit des notes (ou demande le premier montage), et clique « Envoyer à Claude », qui fait les modifications en arrière-plan et rend une nouvelle version.

**Architecture:** Process principal Electron = petits modules Node purs et testables (`lib/`) : stockage des notes et versions dans `<projet>/.montage/`, médias via ffmpeg (aperçus, vignettes, forme d'onde), lancement de `claude -p` avec un protocole de retour par fichier `result.json`. Le renderer (HTML/JS sans framework) dessine lecteur, timeline sur canvas et liste des notes, et parle au main par IPC via `preload.js`.

**Tech Stack:** Electron (dernière stable, vérifier la doc à jour), Node 26, `node:test`, ffmpeg/ffprobe 9.1 (déjà sur le PATH), electron-builder (cible Windows NSIS + raccourci Bureau), Claude Code CLI.

**Spec:** `video-agent/tools/montage/DESIGN.md`

## Global Constraints

- Code dans `video-agent/tools/montage/app/`. `git init` dans `video-agent/tools/montage/` (le dossier racine n'est pas un dépôt), commits fréquents.
- Interface entièrement en français, sobre : police épurée, couleurs douces, pas de jaune vif.
- ffmpeg : jamais `-c:a aac` (bloque sur ce PC), toujours `-c:a aac_mf`.
- Aucun envoi de vidéo vers un service extérieur. Rien de payant.
- Les rushes et les mp4 montés ne sont jamais modifiés ni écrasés par l'appli. Chaque version est copiée dans `.montage/versions/vN.mp4`.
- `claude` est lancé avec `cwd = C:\Users\FlowUP\Desktop\video tiktok` (pour CLAUDE.md, la mémoire et les skills), jamais avec `--dangerously-skip-permissions`.
- Une seule tâche Claude à la fois par projet.
- États d'une note, exactement : `a_faire`, `en_cours`, `fait`, `question`, `echec`.

## Review Focus

1. **Chemins avec espaces et accents** (`C:\Users\FlowUP\Desktop\video tiktok\…`, un dossier « Histoires é ») : ffmpeg et claude reçoivent les chemins en arguments de `spawn`, jamais dans une chaîne shell. Le test est dans la tâche 3 (fixture dans un dossier `dossier é avec espaces`).
2. **.MOV d'iPhone vertical avec rotation** : l'aperçu doit sortir à l'endroit (1080×1920 → 540×960, pas couché). Le test est dans la tâche 3 (fixture avec `-metadata:s:v rotate=90`, ou `display_rotation`).
3. **Claude qui plante, ou finit sans écrire `result.json`** : les notes `en_cours` repassent en `echec` avec un message, le verrou est libéré et le journal est gardé. Le test est dans la tâche 4.
4. **Claude qui réécrit le même mp4** (short-editing réécrit `output/<nom>.mp4`) : la v1 copiée dans `.montage/versions/v1.mp4` reste intacte et la v2 est une nouvelle copie. Le test est dans la tâche 2.
5. **Appli fermée pendant une tâche, ou verrou orphelin** : à l'ouverture, un verrou dont le pid n'existe plus est supprimé, et ses notes `en_cours` passent en `echec`. Le test est dans la tâche 4.

---

### Task 1: Squelette et stockage des notes

**Files:**
- Create: `app/package.json` (scripts `test`: `node --test test/`, `start`: `electron .`), `app/lib/store.js`, `app/test/store.test.js`, `.gitignore` (`node_modules`, `dist`)

**Interfaces:**
- Produces (`lib/store.js`) :
  - `montageDir(projectDir: string): string` → `<projectDir>/.montage` (créé si absent, avec `cache/`, `versions/`, `logs/`)
  - `loadNotes(projectDir): Note[]` (renvoie `[]` si pas de fichier)
  - `addNote(projectDir, {version: number|null, start: number|null, end: number|null, text: string}): Note`
  - `updateNote(projectDir, id: string, patch: Partial<Note>): Note` (lève une erreur si id inconnu)
  - `Note = {id, version, start, end, text, state, question: string|null, answer: string|null, createdAt, updatedAt}`. `start=null` = note générale ou demande de premier montage. `end=null` = instant ponctuel.
  - Écriture atomique : fichier `.tmp` puis `rename`.

- [ ] **Step 1: Tests** `addNote crée une note a_faire avec id unique`, `loadNotes relit ce qui a été écrit`, `updateNote change state et question`, `updateNote id inconnu lève une erreur`, `note générale : start et end null acceptés`, `rien d'autre que notes.json écrit hors de .montage` (projet temporaire `fs.mkdtemp`).
- [ ] **Step 2:** `npm test` → les tests échouent (module absent).
- [ ] **Step 3:** Implémenter `lib/store.js` (id avec `crypto.randomUUID()`, dates ISO).
- [ ] **Step 4:** `npm test` → tout passe.
- [ ] **Step 5:** Commit « store des notes ».

### Task 2: Scan du projet, versions et sous-titres

**Files:**
- Create: `app/lib/project.js`, `app/test/project.test.js`

**Interfaces:**
- Consumes: `montageDir` (tâche 1)
- Produces (`lib/project.js`) :
  - `scanProject(dir): {rushes: string[], images: string[], sounds: string[], renders: string[]}`. Rushes : `.mov .mp4 .m4v` hors `output/`, `out/` et `.montage/`. Images : `.jpg .jpeg .png .webp`. Sons : `.wav .mp3 .m4a`. Renders : `output/*.mp4` et `out/*.mp4`. Récursif, profondeur 3, ignore `node_modules` et `.montage`.
  - `listVersions(projectDir): Version[]` où `Version = {n: number, file: string /* .montage/versions/vN.mp4 */, source: string, createdAt, noteIds: string[]}`, lu depuis `.montage/versions.json`.
  - `registerVersion(projectDir, sourceMp4: string, noteIds: string[]): Version` : copie `sourceMp4` vers `versions/v{n+1}.mp4` (`fs.copyFileSync`), n'écrase jamais un fichier existant.
  - `trackedRender(projectDir): string|null` / `setTrackedRender(projectDir, path)` : le mp4 que l'appli suit (stocké dans `versions.json`).
  - `loadWords(projectDir): {text, start, end}[]` : lit `assets/timeline.json` → `words`, sinon `[]`.

- [ ] **Step 1: Tests** :
  - `scanProject range rushes/images/sons/renders` (arborescence factice de fichiers vides) ;
  - `registerVersion copie en v1 puis v2` ;
  - **`réécrire le mp4 source ne touche pas v1`** (Review Focus 4 : écrire « A », register, réécrire « B » dans la source, register, v1 contient « A » et v2 « B ») ;
  - `loadWords lit timeline.json`, avec le format réel : `{"words":[{"text":"Les","start":0,"end":0.058,...}]}` ;
  - `loadWords sans fichier renvoie []`.
- [ ] **Step 2:** `npm test` → échec.
- [ ] **Step 3:** Implémenter.
- [ ] **Step 4:** `npm test` → passe.
- [ ] **Step 5:** Commit « scan, versions, sous-titres ».

### Task 3: Médias (ffprobe, aperçu, vignettes, forme d'onde)

**Files:**
- Create: `app/lib/media.js`, `app/test/media.test.js`, `app/test/fixtures.js` (génère les fixtures avec ffmpeg dans un dossier temporaire)

**Interfaces:**
- Produces (`lib/media.js`, toutes async, ffmpeg via `child_process.spawn` avec un tableau d'arguments) :
  - `probe(file): Promise<{duration: number, fps: number, width: number, height: number}>` : largeur et hauteur **après rotation**.
  - `ensureProxy(projectDir, src): Promise<string>` → `.montage/cache/<hash>.mp4` : H.264 `-preset veryfast -crf 28`, plus grand côté 960, `-c:a aac_mf -b:a 128k`, `-movflags +faststart`. Clé de cache = sha1(chemin + taille + mtime). Réutilisé s'il existe.
  - `ensureThumbs(projectDir, src, {every: 0.5}): Promise<{sprite: string, every: number, count: number, w: number, h: number}>` : une planche JPG (`fps=2,scale=-2:96,tile=…`) et son json.
  - `ensureWaveform(projectDir, src): Promise<number[]>` : pics max-abs normalisés 0–1, un par 10 ms (ffmpeg `-ac 1 -ar 8000 -f s16le -` lu en Node), mis en cache en json.

- [ ] **Step 1: Fixtures** : `makeFixture(dir, {rotate})` produit un `testsrc=size=320x180:rate=30:duration=3` + `sine` dans **`<tmp>/dossier é avec espaces/clip.mov`**, avec ou sans rotation 90.
- [ ] **Step 2: Tests** :
  - `probe donne durée ≈3 et fps 30` ;
  - **`probe vidéo tournée donne 180x320`** (Review Focus 2) ;
  - **`ensureProxy marche dans un chemin avec espaces et accents`** (Review Focus 1) et produit un mp4 lisible (probe OK, hauteur > largeur pour la fixture tournée) ;
  - `ensureProxy deuxième appel réutilise le cache` (même mtime du fichier) ;
  - `ensureWaveform renvoie ≈300 valeurs entre 0 et 1` ;
  - `ensureThumbs count = 6`.
- [ ] **Step 3:** `npm test` → échec.
- [ ] **Step 4:** Implémenter.
- [ ] **Step 5:** `npm test` → passe. Vérifier aussi à la main `ensureProxy` sur `C:\Users\FlowUP\Desktop\video tiktok\vlog 9.MOV` : aperçu fluide et à l'endroit.
- [ ] **Step 6:** Commit « médias ».

### Task 4: Lancement de Claude (tâches)

**Files:**
- Create: `app/lib/job.js`, `app/test/job.test.js`, `app/test/fake-claude.js` (faux CLI pour les tests)

**Interfaces:**
- Consumes: `loadNotes`, `updateNote` (tâche 1), `registerVersion`, `trackedRender`, `setTrackedRender`, `scanProject` (tâche 2)
- Produces (`lib/job.js`) :
  - `findClaude(): string|null` (`where claude`, plus `%USERPROFILE%\.local\bin\claude.exe` et `%APPDATA%\npm\claude.cmd`)
  - `buildPrompt({projectDir, mode: 'premier'|'corrections', version: Version|null, notes: Note[], rushes: string[]}): string`
  - `startJob(projectDir, {claudePath, onLog}): {pid, done: Promise<JobResult>}` : refuse (erreur `deja_en_cours`) si `.montage/job.lock` est valide. Passe les notes `a_faire` en `en_cours`, écrit le verrou `{pid, startedAt, noteIds}` et le journal `.montage/logs/<date>.log`.
  - `stopJob(projectDir): void` (tue l'arbre de processus avec `taskkill /PID <pid> /T /F`, notes `en_cours` → `a_faire`, verrou supprimé)
  - `recoverStaleLock(projectDir): boolean` : pid mort → notes `en_cours` → `echec`, verrou supprimé
  - `JobResult = {ok: boolean, version: Version|null, error: string|null}`
- **Protocole de retour** (écrit dans le prompt) : avant de finir, Claude écrit `<projet>/.montage/result.json` :
  `{"render": "<chemin absolu du mp4 rendu>", "notes": [{"id": "...", "state": "fait"|"question", "question": "texte ou null"}]}`.
  À la fin du processus : lire `result.json`, `registerVersion(render, ids des notes faites)`, `setTrackedRender(render)` si c'était le premier montage, appliquer les états, supprimer `result.json` et le verrou. Code ≠ 0 ou `result.json` absent ou invalide → notes `en_cours` → `echec`, `error` = dernières lignes du journal.
- **Commande** : `spawn(claudePath, ['-p', prompt, '--output-format', 'stream-json', '--verbose', '--allowedTools', 'Read,Write,Edit,Glob,Grep,Skill,Bash(node:*),Bash(npx:*),Bash(python:*),Bash(ffmpeg:*),Bash(ffprobe:*)'], {cwd: 'C:\\Users\\FlowUP\\Desktop\\video tiktok'})`. Stdout et stderr vont au journal et à `onLog`.
- **Contenu du prompt** (en français), ce qu'il doit dire :
  - le chemin du projet, le mode, le mp4 de la version visée et sa durée ;
  - chaque note : `[id] 12,40 s → 13,80 s : texte` (ou « note générale »), avec la question et la réponse précédentes s'il y en a ;
  - en mode premier : les rushes cochés et la demande ; utiliser le skill `editing` et ranger le projet selon les habitudes ;
  - ne jamais modifier les rushes ;
  - si une note est ambiguë, ne pas deviner : la mettre en `question` avec une question courte ;
  - la ligne du protocole `result.json` ci-dessus, mot pour mot.

- [ ] **Step 1: Faux CLI** `fake-claude.js` : comportement choisi par la variable d'environnement `FAKE_MODE` = `ok` (copie un mp4 de fixture, écrit `result.json` avec une note `fait` et une `question`), `crash` (exit 1), `silent` (exit 0 sans `result.json`), `slow` (attend 30 s).
- [ ] **Step 2: Tests** :
  - `ok : note fait, note question avec texte, version v2 créée` ;
  - **`crash : notes en echec, verrou supprimé, journal présent`** (Review Focus 3) ;
  - **`silent : notes en echec`** (Review Focus 3) ;
  - `deuxième startJob pendant slow lève deja_en_cours` ;
  - `stopJob sur slow : notes repassent a_faire` ;
  - **`recoverStaleLock avec pid inexistant : notes en echec`** (Review Focus 5) ;
  - `buildPrompt contient les instants au format 12,40 s et la ligne result.json` ;
  - `premier montage : setTrackedRender appelé, v1 créée`.
- [ ] **Step 3:** `npm test` → échec.
- [ ] **Step 4:** Implémenter (`claudePath` injectable pour viser le faux CLI : `process.execPath` + script).
- [ ] **Step 5:** `npm test` → passe.
- [ ] **Step 6:** Commit « tâches Claude ».

### Task 5: Fenêtre Electron et IPC

**Files:**
- Create: `app/main.js`, `app/preload.js`, `app/renderer/index.html`, `app/renderer/styles.css`, `app/renderer/app.js`

**Interfaces:**
- Consumes: tous les `lib/`.
- Produces : `window.montage` (exposé via `contextBridge`, `contextIsolation: true`, `nodeIntegration: false`) :
  - `chooseFolder(): Promise<string|null>` (`dialog.showOpenDialog`, `openDirectory`) ;
  - `openProject(dir): Promise<{scan, versions, tracked, notes, words, claudeFound: boolean, job: {running: boolean}}>` (appelle `recoverStaleLock`, puis, s'il n'y a pas de version et qu'un seul render existe, `registerVersion` de celui-ci en v1. S'il y en a plusieurs, l'UI demande lequel suivre) ;
  - `chooseRender(dir, path)`, `getMedia(dir, file): Promise<{proxyUrl, probe, thumbs, waveform}>` ;
  - `addNote`, `updateNote`, `startJob(dir)`, `stopJob(dir)` ;
  - événements `onJobLog(cb)`, `onJobDone(cb)`.
  - Les fichiers locaux sont servis au renderer par un protocole personnalisé `montage://` (`protocol.handle`), avec prise en charge des requêtes Range pour que la vidéo puisse être parcourue.
- Le dernier projet ouvert est mémorisé (`app.getPath('userData')/state.json`) et rouvert au lancement.

- [ ] **Step 1:** Implémenter main et preload. L'écran d'accueil propose « Ouvrir un dossier de projet » et le dernier projet ouvert.
- [ ] **Step 2:** `npm start`, ouvrir une copie de `video-agent/edits/short-louvre` (copiée dans le scratchpad, pour ne rien toucher au vrai projet) : la console affiche le scan, la v1 est créée dans `.montage/versions/`, et un `<video>` de test lit l'aperçu et peut être parcouru.
- [ ] **Step 3:** Commit « fenêtre et IPC ».

### Task 6: Lecteur et timeline

**Files:**
- Create: `app/renderer/timeline.js`, `app/renderer/player.js`
- Modify: `app/renderer/app.js`, `app/renderer/styles.css`, `app/renderer/index.html`

**Interfaces:**
- Consumes: `getMedia` (tâche 5), `words` de `openProject`
- Produces : `createTimeline(canvas, {duration, fps, thumbs, waveform, words, notes}): {setTime(t), setNotes(notes), on('seek'|'select'|'noteclick', cb), zoom(f)}`. `select` émet `{start, end}` (un glisser) ou `{start, end: null}` (un clic).

- [ ] **Step 1:** Panneau gauche repliable « Fichiers du projet » (rushes, images, sons, renders de `scanProject`, avec le nom et la durée pour les vidéos). Lecteur en haut. Timeline en dessous avec 4 bandes : graduation (mm:ss,cc), vignettes, forme d'onde, mots (si `words` n'est pas vide). Les repères des notes sont colorés par état (`a_faire` gris doux, `en_cours` bleu, `fait` vert, `question` orange, `echec` rouge doux). Un passage s'affiche en bande, un instant en trait.
- [ ] **Step 2:** Interactions : clic = curseur + sélection d'un instant ; glisser = passage ; molette + Ctrl = zoom ; molette = défiler ; Espace = lecture/pause ; ← → = une image (1/fps) ; Maj+← → = 1 s. Le curseur suit la lecture.
- [ ] **Step 3:** Vérifier à la main sur la copie de short-louvre : les mots tombent sur la voix, le zoom descend jusqu'à l'image, la lecture est fluide.
- [ ] **Step 4:** Commit « lecteur et timeline ».

### Task 7: Notes, envoi à Claude, versions, premier montage

**Files:**
- Create: `app/renderer/notes.js`, `app/renderer/first-edit.js`
- Modify: `app/renderer/app.js`, `app/renderer/styles.css`

**Interfaces:**
- Consumes: `createTimeline` (tâche 6), IPC (tâche 5)

- [ ] **Step 1: Notes.**
  - Après une sélection, une zone de saisie apparaît sous la timeline avec l'instant ou le passage affiché (« 0:12,40 → 0:13,80 »). Entrée valide la note.
  - Un bouton « Note générale » crée une note sans instant.
  - La liste des notes est à droite. Cliquer sur une note amène le curseur au bon endroit. Une note `a_faire` se modifie ou se supprime.
  - Une note `question` affiche la question et un champ « Répondre », qui enregistre `answer` et remet la note en `a_faire`. Une note `echec` affiche un bouton « Réessayer ».
- [ ] **Step 2: Envoi.**
  - Le bouton « Envoyer à Claude » est actif s'il existe au moins une note `a_faire`.
  - Pendant la tâche : bandeau « Claude travaille… », les dernières lignes du journal sont repliables, et un bouton « Arrêter ».
  - À la fin : la nouvelle version est sélectionnée et les notes sont rafraîchies.
  - Si `claudeFound` est faux, le bouton est remplacé par un message expliquant d'installer Claude Code, avec la commande de la tâche 8.
- [ ] **Step 3: Versions.** Un sélecteur « v1, v2, … » au-dessus du lecteur. Changer de version garde l'instant du curseur. Les notes affichées sont toutes les notes, et chacune indique sur quelle version elle a été posée.
- [ ] **Step 4: Premier montage.** Si le projet n'a aucune version et aucun render, la zone « Demander un montage » s'affiche :
  - la liste des rushes à cocher (tous cochés), chacun avec sa vignette et sa durée ;
  - un champ de demande et le bouton « Envoyer à Claude » (crée une note `start=null` et lance une tâche en mode `premier` avec les rushes cochés) ;
  - quand la v1 arrive, l'appli passe en mode timeline.
- [ ] **Step 5:** Tester à la main de bout en bout avec le faux CLI (variable `MONTAGE_CLAUDE` qui force le chemin du CLI) : poser 2 notes, envoyer, voir v2, répondre à la question, renvoyer, arrêter une tâche lente.
- [ ] **Step 6:** Commit « notes, envoi, versions, premier montage ».

### Task 8: Paquet Windows, icône, Claude Code, essai réel

**Files:**
- Create: `app/build/icon.ico`, `app/electron-builder.yml`, `README.md` (en français, pour Tom : installer, lancer, mettre à jour)
- Modify: `app/package.json` (script `dist`)

- [ ] **Step 1:** Fabriquer l'icône en code : un clap de cinéma ou une pellicule, couleurs douces, 256 px, convertie en `.ico`.
- [ ] **Step 2:** Configurer electron-builder : cible `nsis`, `productName: "Montage"`, raccourci Bureau et menu Démarrer, `oneClick: true`. Lancer `npm run dist`, ce qui produit `dist/Montage Setup x.y.z.exe`.
- [ ] **Step 3:** Claude Code CLI. C'est **Tom** qui le lance, dans son terminal (installeur officiel Windows : vérifier la commande à jour dans la doc Claude Code avant de la lui donner), puis `claude` une fois pour se connecter. Il faut vérifier que `findClaude()` le trouve. Ne pas lancer l'installation à sa place sans son accord.
- [ ] **Step 4:** Tom installe l'appli. Avertissement « éditeur inconnu » : cliquer sur « Informations complémentaires », puis « Exécuter quand même ».
- [ ] **Step 5: Essai réel** sur une **copie** de `video-agent/edits/short-louvre` :
  - une note précise (« 0:03,70 → 0:04,50 : zoom plus fort sur le visage ») et une note volontairement floue (« change ça ») ;
  - envoyer, puis vérifier :
    - v2 rendue et la première note `fait` ;
    - la note floue en `question` ;
    - v1 intacte ;
    - aucun rush modifié ;
    - journal présent.
- [ ] **Step 6:** Commit « paquet Windows », puis mettre à jour la mémoire (nouveau fichier `appli-montage.md` et son pointeur dans MEMORY.md).
