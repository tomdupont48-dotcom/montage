# IA locale de l'appli Montage — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une IA locale (Ollama) passe en premier sur toutes les notes de Tom, fait ce qu'elle sait avec des outils vérifiés, passe le reste à Claude, et apprend de chaque relais de Claude et de chaque 👍/👎 de Tom.

**Architecture:** Nouveau dossier `app/lib/ia/`. L'IA locale ne renvoie que du JSON (des opérations d'outils). L'appli les vérifie puis les applique : pour un short face caméra, dans un bloc balisé ajouté à la fin de `source/spec.js` (le reste du fichier n'est jamais touché), puis rendu avec le moteur short-editing. Un nouvel orchestrateur `lib/send.js` enchaîne l'IA locale puis Claude (le `startJob` existant), et produit une seule version par envoi. L'apprentissage passe par une bibliothèque d'exemples commune (`video-agent/tools/montage/ia-locale/`) relue à chaque note, et par des outils que Claude ajoute.

**Tech Stack:** Electron 45, Node 26 (`node:test`, `node:vm`, `fetch`), Ollama HTTP API (`http://127.0.0.1:11434` : `/api/tags`, `/api/chat` avec `format: "json"`, `/api/embed`, `/api/pull`), moteur `.claude/skills/short-editing/engine/short.mjs`.

**Spec:** `video-agent/tools/montage/DESIGN-IA-LOCALE.md` (et `DESIGN.md` pour l'appli de base).

## Global Constraints

- Rien de payant ; l'IA locale n'envoie rien hors du PC.
- L'IA locale n'écrit aucun fichier et ne lance aucune commande : seule l'appli applique ses opérations, après vérification.
- Rushes jamais modifiés ; `.montage/versions/` jamais écrasé ; une seule tâche par projet (verrou `job.lock` existant).
- `spec.js` : seul le bloc entre `// <<IA-LOCALE>>` et `// <</IA-LOCALE>>` est écrit par l'appli. Copie avant chaque passage ; si le rendu échoue, copie remise et note chez Claude.
- Un 👎 n'est jamais une interdiction : il ne désactive aucun outil et n'efface aucun exemple 👍. Préférences en « plutôt / souvent » seulement, tirées d'au moins 3 corrections concordantes, effaçables.
- Une seule nouvelle version par envoi.
- ffmpeg : `aac_mf`, jamais `aac`.
- Textes de l'interface en français.
- Ollama absent ou coupé par Tom : tout part chez Claude, comme avant. L'installation d'Ollama et le téléchargement du modèle (~5 Go) ne se font qu'avec l'accord explicite de Tom.
- Tests : `cd video-agent/tools/montage/app && npm test` reste vert (31 tests existants + nouveaux).

## Review Focus

1. Réponse de l'IA locale illisible, tronquée, avec des champs inventés ou des instants hors de la vidéo → refusée proprement, la note part chez Claude, rien n'est appliqué.
2. Rendu local qui plante ou dépasse le délai → `spec.js` remis exactement comme avant (octet pour octet), notes chez Claude, pas de version créée.
3. Claude échoue après un passage local réussi → les notes faites localement gardent leur rendu (rendu local de secours), une seule version.
4. Recette de Claude qui ne correspond pas à son vrai changement de `spec.js` → exemple gardé mais marqué « non vérifié » et moins montré, jamais pris pour une vérité.
5. Outil ajouté par Claude dont le test échoue ou qui plante au chargement → ignoré, listé « inactif » avec la raison, l'appli démarre quand même.

---

### Task 1: Conversion des instants et type de projet

**Files:**
- Create: `app/lib/ia/timemap.js`, `app/lib/ia/kind.js`
- Test: `app/test/ia-timemap.test.js`

**Interfaces:**
- Produces: `outToSrc(timeline, t) -> number|null`, `srcToOut(timeline, s) -> number|null` (timeline = contenu de `assets/timeline.json` : `speed`, `keeps: [[srcStart, srcEnd, outStart]]`; out = outStart + (s - srcStart)/speed). `projectKind(dir) -> 'short'|'short-vide'|'3d'|'autre'` : `short` si `source/spec.js` ; `short-vide` si aucun rendu et au moins une vidéo rush ; `3d` si un `.blend` ou `.uproject` ; sinon `autre`.

- [ ] **Step 1: Write the failing tests** — `outToSrc`/`srcToOut` sur la timeline de `short-louvre-essai` recopiée dans le test (speed 1.15, keeps `[[7.8333,10.2333,0],[10.2667,10.9,2.086957],[138.8667,144.6333,2.637681]]`) : `outToSrc(tl, 0) ≈ 7.8333`, `outToSrc(tl, 1) ≈ 8.9833`, `outToSrc(tl, 3) ≈ 139.2584` (à 1e-3), `srcToOut(tl, 139.2584) ≈ 3`, instant dans une coupe (`srcToOut(tl, 50)`) → `null`, `outToSrc(tl, 999)` → `null`. `projectKind` sur 4 dossiers temporaires (fixtures existantes de `test/fixtures.js`).
- [ ] **Step 2: Run** `node --test test/ia-timemap.test.js` — Expected: FAIL (module absent).
- [ ] **Step 3: Implement** les deux fichiers.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "IA locale : conversion des instants et type de projet"`.

### Task 2: Bloc IA dans spec.js et registre d'outils

**Files:**
- Create: `app/lib/ia/patch.js`, `app/lib/ia/registry.js`
- Test: `app/test/ia-patch.test.js`

**Interfaces:**
- Produces:
  - Un outil = module `{ name, description, kinds: string[], params: {nom: {type:'number'|'string'|'boolean'|'enum', min?, max?, values?, required?}}, check(p, ctx) -> string[] (erreurs), patch?(S, p) /* tourne dans spec.js, sans dépendance */, run?(ctx, p) -> Promise<void> /* côté Node, outils hors short */, final?: boolean }`. `ctx = { projectDir, kind, timeline, duration, assets: string[] }`.
  - `validateOp(tool, op, ctx) -> string[]` : vérifie types, bornes, champs inconnus, puis `tool.check`.
  - `readBlock(specText) -> ops[]`, `writeBlock(specText, ops, tools) -> string` : le bloc contient `window.__IA_OPS = [...]` (JSON) puis, pour chaque outil utilisé, `({name}).patch.toString()` et une boucle qui applique chaque op à `window.SPEC` dans un `try` (une op qui plante est sautée et notée dans `window.__IA_ERR`).
  - `evalSpec(specText) -> { SPEC, errors }` : exécute le texte dans `node:vm` avec `window = {}`.
  - `loadTools(dirs: string[]) -> { tools: Map, inactive: [{file, raison}] }`.

- [ ] **Step 1: Write the failing tests** : `writeBlock` sur le vrai `spec.js` de `short-louvre-essai` (copié en fixture `test/fixtures/spec-louvre.js`) ne change aucun octet hors du bloc ; `writeBlock` deux fois remplace le bloc au lieu d'en ajouter un ; `readBlock(writeBlock(x, ops)) deep-equals ops` ; `evalSpec` d'un spec avec une op `zoom` factice ajoute bien la clé ; une op dont `patch` lève une erreur n'empêche pas les autres et remplit `__IA_ERR` ; `validateOp` refuse un champ inconnu, un nombre hors bornes, un enum invalide ; `loadTools` sur un dossier contenant un module qui lève au `require` → `inactive` avec la raison, les autres chargés.
- [ ] **Step 2: Run** `node --test test/ia-patch.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** `patch.js` et `registry.js`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : bloc balisé dans spec.js et registre d'outils"`.

### Task 3: Outils de départ pour les shorts face caméra

**Files:**
- Create: `app/lib/ia/tools/short/*.js` (un fichier par outil)
- Test: `app/test/ia-tools-short.test.js`

**Interfaces:**
- Consumes: format d'outil et `evalSpec` (Task 2), `outToSrc` (Task 1).
- Produces: outils `kinds: ['short']`, paramètres en **temps de la vidéo montée** (`t`, `de`, `a`) que `check` contrôle (dans `[0, duration]`, et convertibles par `outToSrc`) ; `patch` reçoit des temps déjà convertis par l'appli (`ctx` remplace `t` par `src` avant écriture). Liste :
  - `zoom` {t, force 1–1.5, duree_ms 0–1500 défaut 400} → ajoute/remplace la clé de `S.zoom.keys` à ±0.05 s ;
  - `zoom_retirer` {t} ;
  - `texte` {t, a?, texte ≤80 car., taille 30–160 défaut 70, x 0–1080 défaut 540, y 0–1920 défaut 330, fond?, couleur?} → ajoute une scène `{type:'board', layer:'over', from, to, push:0, items:[{k:'label', ...}]}` (`to` par défaut `from+2.5`) ;
  - `image` {t, a?, fichier ∈ `assets/images|icons|logos`, taille 80–900 défaut 300, x, y} ;
  - `scene_retirer` {t} → retire la scène `board` qui couvre `t` (la plus proche) ;
  - `bruitage` {t, son ∈ fichiers de `assets/sfx/` + `pop|thud|swish`, gain -30–0 défaut -10} ;
  - `bruitage_retirer` {t} ;
  - `musique` {volume -30–0?, decalage 0–120?, bed?} ;
  - `sous_titre_corriger` {de, vers} → `captions.replace` ;
  - `sous_titre_valoriser` {mot} → `captions.emph` ;
  - `sous_titres_masquer` {t, a}.

- [ ] **Step 1: Write the failing tests** : pour chaque outil, une op valide appliquée au spec Louvre via `writeBlock` + `evalSpec` produit exactement le changement attendu (ex. `zoom {t:3, force:1.3}` → une clé `[139.258, 1.3, 400]` à 1e-3 ; `zoom` sur l'instant d'une clé existante la remplace au lieu d'en ajouter une ; `image` avec un fichier absent → erreur de `check` « image introuvable » ; `texte` à `t` hors vidéo → erreur ; `sous_titre_corriger` ajoute `['loup','Louvre']` sans doublon).
- [ ] **Step 2: Run** `node --test test/ia-tools-short.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** les 11 outils.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : 11 outils pour les shorts face caméra"`.

### Task 4: Client Ollama et faux serveur de test

**Files:**
- Create: `app/lib/ia/ollama.js`, `app/test/fake-ollama.js`
- Test: `app/test/ia-ollama.test.js`

**Interfaces:**
- Produces: `status(base) -> {ok, models: string[]}` (jamais d'exception : `ok:false` si injoignable) ; `chatJson(base, {model, system, user, timeoutMs}) -> object` (POST `/api/chat`, `stream:false`, `format:'json'`, `options:{temperature:0.2}` ; lève `ia_timeout`, `ia_injoignable`, `ia_json_invalide`) ; `embed(base, model, texts) -> number[][]|null` (null si échec) ; `pull(base, model, onProgress)` (flux `/api/pull`). `fake-ollama.js` : `startFake({reply, delayMs, embed}) -> {base, close, requests}`.

- [ ] **Step 1: Write the failing tests** contre le faux serveur : `status` quand le serveur est fermé → `{ok:false}` ; `chatJson` renvoie l'objet ; réponse non-JSON → `ia_json_invalide` ; `delayMs` > `timeoutMs` → `ia_timeout` ; la requête envoyée contient `format:'json'` ; `embed` renvoie les vecteurs, `null` si 500 ; `pull` appelle `onProgress` avec les pourcentages.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** avec `fetch` et `AbortController`.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : client Ollama"`.

### Task 5: Bibliothèque d'exemples et préférences

**Files:**
- Create: `app/lib/ia/library.js`
- Test: `app/test/ia-library.test.js`

**Interfaces:**
- Produces (dossier commun `iaDir`, par défaut `video-agent/tools/montage/ia-locale/`, remplaçable par `MONTAGE_IA_DIR` pour les tests) :
  - `addExample(iaDir, ex) -> id` ; `ex = { projet, kind, consigne, contexte: {mots, t, reglages}, ops, auteur:'ia'|'claude', verifie: boolean, verdict:null|'bon'|'pas_bon', raison:null, correction:null|{ops, auteur}, vecteur?:number[] }` dans `exemples.jsonl` ;
  - `updateExample(iaDir, id, patch)` ;
  - `similar(iaDir, {consigne, kind, vecteur?}, n=6) -> ex[]` : cosinus si vecteurs, sinon mots communs (minuscules, sans accents, mots ≥3 lettres) ; même `kind` d'abord ; garantit jusqu'à 2 exemples « corrigés » (verdict `pas_bon` avec correction) s'il en existe de proches ; `verifie:false` pèse ×0.5 ;
  - `stats(iaDir) -> {faites, bons, pasBons, autonomie}` (auteur `ia`) ; `autonomie` = part des notes des 30 derniers jours faites par l'IA locale seule, sans Claude (en %) ;
  - `derivePreferences(iaDir)` : pour chaque couple (outil, paramètre numérique), si ≥3 exemples `pas_bon` avec correction sur le même outil ont la valeur corrigée du même côté (toutes plus basses ou toutes plus hautes), écrit `{id, texte:'Tom préfère plutôt un <param> plus <faible|fort> pour « <outil> » (ex. <ia> → <claude>)', appuis:[ids]}` dans `preferences.json`. Ne retire jamais d'outil, ne touche jamais aux exemples ;
  - `listPreferences`, `deletePreference(iaDir, id)` (une préférence effacée n'est pas recréée par les mêmes appuis : liste `effacees`).

- [ ] **Step 1: Write the failing tests** : ajout/lecture ; `similar` classe « zoom plus fort sur le mot » au-dessus de « baisse la musique » (mots) ; avec vecteurs, cosinus ; deux exemples corrigés proches présents même s'ils ont un score plus bas que 6 exemples bons ; un exemple `pas_bon` ne retire pas les exemples `bon` du même outil ; 2 corrections concordantes → aucune préférence, 3 → une, formulée avec « plutôt » et sans « jamais »/« toujours » ; 3 corrections discordantes → aucune ; préférence effacée → pas recréée.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : bibliothèque d'exemples et préférences"`.

### Task 6: Le passage de l'IA locale sur les notes

**Files:**
- Create: `app/lib/ia/localpass.js`
- Test: `app/test/ia-localpass.test.js`

**Interfaces:**
- Consumes: Tasks 1–5.
- Produces: `localPass({ projectDir, notes, mode, tools, ctx, iaDir, ollama:{base, model, embedModel, seuil, timeoutMs} }) -> Promise<{ faites: [{id, ops, partiel:boolean, reste:string|null, confiance}], pourClaude: [{id, raison}] }>`.
  - Une requête par note. Message système fixe (français) : rôle, liste des outils du `kind` (nom, description, paramètres), règles (« réponds seulement en JSON », temps en secondes de la vidéo montée, « si tu n'as pas l'outil, dis-le »), préférences en cours, puis les exemples proches (consigne → ops ; pour un corrigé : « tu avais fait X, Tom a dit "<raison>", la bonne réponse était Y »).
  - Message utilisateur : consigne de la note (avec sa réponse à une question s'il y en a), instant/plage, mots prononcés à ±3 s (depuis `assets/timeline.json` `words`), réglages existants à ±2 s (clés de zoom, scènes, sons, en temps monté).
  - Réponse attendue : `{"etat":"fait"|"partiel"|"inconnu", "ops":[{"outil":"...", ...params}], "reste":"...", "raison":"...", "confiance":0..1}`.
  - Va chez Claude si : aucun outil pour ce `kind` (sans appel au modèle), note `forceClaude`, `etat:"inconnu"`, `confiance < seuil` (0.6), une op invalide (`validateOp`), erreur ou délai Ollama, `ops` vide avec `etat:"fait"`. La raison est gardée en clair pour Tom.

- [ ] **Step 1: Write the failing tests** avec `fake-ollama` : réponse « fait » valide → dans `faites` ; « partiel » → dans `faites` avec `reste` ET le reste part chez Claude (raison = reste) ; outil inconnu dans les ops → chez Claude « outil inconnu » ; instant hors vidéo → chez Claude ; confiance 0.4 → chez Claude ; délai dépassé → chez Claude « l'IA locale a mis trop de temps » ; projet `3d` sans outil → chez Claude sans aucune requête envoyée au faux serveur ; note `forceClaude` → chez Claude sans requête ; le message système contient un exemple corrigé quand la bibliothèque en a un proche, et les préférences.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : passage sur les notes et aiguillage"`.

### Task 7: Appliquer et rendre un short (avec premier montage)

**Files:**
- Create: `app/lib/ia/short-kind.js`
- Test: `app/test/ia-short-kind.test.js`

**Interfaces:**
- Produces:
  - `applyOps(projectDir, ops, tools) -> {backup}` : copie `source/spec.js` → `.montage/ia/spec-<horodatage>.js`, convertit les temps (outToSrc), ajoute les ops au bloc existant (les anciennes ops sont gardées), écrit, puis `evalSpec` : si `SPEC` absent ou `__IA_ERR` non vide → restaure et lève `ia_spec_invalide`.
  - `restore(projectDir, backup)`.
  - `render(projectDir, {engine, cwd, timeoutMs, onLog}) -> mp4Path` : `node <engine>/short.mjs all <projectDir>` (cwd = racine `video tiktok`), puis le mp4 de `output/` modifié après le début (hors `-rough`, `-poster`) ; lève `rendu_echec` (code ≠ 0, délai, aucun mp4).
  - `initShort(projectDir, rush, {engine, cwd, onLog})` (premier montage d'un `short-vide`) : `init <projectDir> --source <rush>`, puis `words`, puis `prepare` ; après, `projectKind` vaut `short`.
  - `engine` vient de `MONTAGE_ENGINE` (tests) sinon `.claude/skills/short-editing/engine`.

- [ ] **Step 1: Write the failing tests** avec un faux moteur `test/fake-short.mjs` (écrit `output/essai.mp4`, ou sort en code 1 selon `FAKE_SHORT=crash`, ou attend selon `slow`) : `applyOps` puis `render` → mp4 retourné ; rendu qui plante → après `restore`, `spec.js` identique octet pour octet à l'original ; op dont le patch lève → `ia_spec_invalide` et fichier intact ; deux `applyOps` successifs gardent les ops des deux ; `initShort` appelle `init`, `words`, `prepare` dans cet ordre (le faux moteur les note dans un fichier).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : appliquer, rendre, premier montage d'un short"`.

### Task 8: Envoi complet IA locale puis Claude, et recettes de Claude

**Files:**
- Create: `app/lib/send.js`, `app/lib/ia/recette.js`
- Modify: `app/lib/job.js` (options `noteFilter`, `extraPrompt`, `onResult` de `startJob` ; `buildPrompt` ajoute la consigne de recette), `app/main.js` (`start-job` appelle `send.startSend`)
- Test: `app/test/send.test.js`, `app/test/ia-recette.test.js`

**Interfaces:**
- Consumes: Tasks 1–7, `job.startJob`, `project.registerVersion`, `project.setTrackedRender`.
- Produces:
  - `startSend(projectDir, opts) -> {done: Promise<{ok, version, local:{ids}, claude:{ids}, error}>}`. Ordre : verrou → réglages (`ia-locale/reglages.json` : `{actif:true, modele:'qwen3:8b', embed:'nomic-embed-text', seuil:0.6, delaiNoteMs:120000, base:'http://127.0.0.1:11434'}`) → si `actif` et Ollama joignable : `short-vide` → `initShort` d'abord (échec → tout chez Claude) ; `localPass` ; `applyOps` des `faites` → notes faites marquées `by:'ia'`, `iaOps`, exemple ajouté (`auteur:'ia'`) → si `pourClaude` vide : `render` local, version, fin ; sinon `startJob` sur ces notes seulement avec `extraPrompt` (« l'IA locale a déjà appliqué ceci dans le bloc IA-LOCALE de spec.js, ne le retire pas ; fais le reste ; rends la vidéo complète ») → notes faites par Claude `by:'claude'` → une seule version avec les ids des deux. Si Claude échoue après un passage local réussi : rendu local de secours pour les notes locales (version avec elles seules), les autres en `echec`. Si le rendu local échoue : `restore`, les notes locales repartent chez Claude dans le même envoi.
  - Projets autres que `short` (3D…) : les ops locales sont exécutées par `tool.run(ctx, p)` dans l'ordre, puis l'outil `final:true` du même `kind` produit le rendu (`ctx.render` = chemin du mp4) ; sans outil `final` pour ce `kind`, toutes les notes partent chez Claude. Test : un outil `run` factice de kind `3d` + un outil `final` factice → version créée sans Claude.
  - Le prompt Claude demande en plus, dans `result.json`, pour chaque note : `"recette": {"ops":[...]} ` en opérations des outils listés (la liste des outils et leurs paramètres est jointe au prompt), ou `{"manque": "<outil qu'il aurait fallu>"}` ; et si un outil manquait et que c'est faisable : créer `ia-locale/outils/<nom>.js` + `<nom>.test.js` au format d'outil (format joint au prompt), et le citer dans `"nouveaux_outils": [...]`.
  - `recette.ingest(projectDir, {note, recette, specAvant, specApres, tools, iaDir})` : exemple `auteur:'claude'` ; `verifie:true` seulement si appliquer `recette.ops` à `specAvant` (via `evalSpec`) donne les mêmes `zoom.keys`, nombre de scènes, `sfx`, `captions`, `music` que `specApres` (à 0.05 s près) ; si la note était un 👎 de l'IA, l'exemple de l'IA reçoit `correction: {ops, auteur:'claude'}` puis `derivePreferences`.

- [ ] **Step 1: Write the failing tests** (`fake-ollama` + `fake-claude` + `fake-short`) : tout local → une version, `startJob` jamais lancé (le faux Claude n'écrit pas `argv.json`) ; mélange → le faux Claude ne reçoit que les notes restantes (prompt lu dans les logs) et une seule version contient les deux ; Ollama coupé → comportement d'avant (tout chez Claude, `by:'claude'`) ; `actif:false` → idem sans aucune requête Ollama ; Claude plante après un local réussi → version avec les notes locales, autres en `echec` ; rendu local qui plante → `spec.js` restauré, notes chez Claude ; recette conforme → `verifie:true` ; recette fausse → `verifie:false` ; `result.json` sans recette → rien ne casse, pas d'exemple Claude.
- [ ] **Step 2: Run** `node --test test/send.test.js test/ia-recette.test.js` — Expected: FAIL.
- [ ] **Step 3: Implement** ; étendre `fake-claude.js` (mode `FAKE_MODE=recette` : écrit une recette et modifie `spec.js`).
- [ ] **Step 4: Run** `npm test` — Expected: PASS (anciens tests compris).
- [ ] **Step 5: Commit** `"Envoi : l'IA locale d'abord, Claude sur le reste, recettes"`.

### Task 9: Outils ajoutés par Claude

**Files:**
- Create: `app/lib/ia/learned-tools.js`
- Test: `app/test/ia-learned-tools.test.js`

**Interfaces:**
- Consumes: `loadTools` (Task 2).
- Produces: `refreshLearnedTools(iaDir) -> {actifs:[name], inactifs:[{name, raison}]}` : pour chaque `outils/<nom>.js`, lance `node --test outils/<nom>.test.js` (délai 60 s) seulement si le fichier ou son test a changé depuis la dernière fois (`outils/.etat.json` : empreinte sha1 → résultat) ; actif seulement si le test existe et passe ; un nom déjà pris par un outil de départ est refusé. Appelé au démarrage et après chaque envoi qui cite `nouveaux_outils`. `allTools(iaDir)` = outils de départ + actifs.

- [ ] **Step 1: Write the failing tests** : outil + test qui passe → actif ; test qui échoue → inactif « son test échoue » ; pas de test → inactif « pas de test » ; module qui lève au chargement → inactif ; nom en double → inactif ; second appel sans changement ne relance pas le test (compteur dans le test) ; changement du fichier → relancé.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"IA locale : outils ajoutés par Claude, actifs seulement si testés"`.

### Task 10: 👍 / 👎 de Tom

**Files:**
- Create: `app/lib/feedback.js`
- Modify: `app/main.js` (IPC `note-verdict`), `app/preload.js`
- Test: `app/test/feedback.test.js`

**Interfaces:**
- Produces: `setVerdict(projectDir, noteId, {verdict:'bon'|'pas_bon', raison?}, iaDir)`. Note `fait` seulement. `bon` → note `verdict:'bon'`, exemple lié `verdict:'bon'`. `pas_bon` (raison obligatoire, une phrase) → exemple lié `verdict:'pas_bon', raison` ; note remise `a_faire` avec `forceClaude:true`, `text` d'origine conservé et `correction: raison` (ajoutée à la consigne envoyée à Claude : « Tom n'est pas content du résultat : "<raison>". Ce n'était pas précisément ce qu'il voulait ; ajuste. »). Changer d'avis (👎 puis 👍) est permis tant que la note n'est pas repartie.

- [ ] **Step 1: Write the failing tests** : 👍 met à jour note et exemple ; 👎 sans raison → erreur `raison_manquante` ; 👎 → note `a_faire` + `forceClaude` + exemple `pas_bon` ; après 👎, les exemples 👍 du même outil sont toujours là et l'outil toujours dans `allTools` ; une note faite par Claude reçoit aussi 👍/👎 (son exemple `auteur:'claude'`).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** — Expected: PASS.
- [ ] **Step 5: Commit** `"Retour de Tom : 👍 / 👎, jamais une interdiction"`.

### Task 11: Interface

**Files:**
- Create: `app/renderer/ia-panel.js`
- Modify: `app/renderer/index.html`, `styles.css`, `notes.js`, `app.js`, `app/main.js` (IPC `ia-status`, `ia-settings-get/set`, `ia-pull-model`, `ia-preferences`, `ia-delete-preference`, `ia-tools`), `app/preload.js`
- Test: `app/test-ui/ia.js` (Playwright, faux Ollama + faux Claude + faux moteur)

**Interfaces:**
- Consumes: Tasks 4, 5, 8, 9, 10.
- Produces, à l'écran :
  - sur chaque note faite : badge **IA locale** ou **Claude** ; boutons **👍 Bon** / **👎 Pas bon** ; 👎 ouvre une case « Qu'est-ce qui ne va pas ? » (une phrase, Entrée pour valider) ; une note passée à Claude par l'IA montre sa raison en petit (« L'IA locale : il me manque un outil pour … ») ;
  - en haut : compteur « IA locale : 12 notes faites, 9 👍 — 70 % sans Claude ce mois-ci » (l'indépendance qui monte) ;
  - panneau « IA locale » (bouton dans la barre) : interrupteur Activée/Coupée ; état d'Ollama (« prête », « pas installée », « modèle manquant » avec bouton **Télécharger le modèle (≈5 Go)** et barre de progression) ; « Ses outils » (actifs, et inactifs avec la raison) ; « Ce qu'elle a compris de tes goûts » (préférences, chacune avec **Effacer**).
  - le journal de l'envoi montre « IA locale : 3 notes faites, 1 passée à Claude ».

- [ ] **Step 1: Write the UI script** `test-ui/ia.js` : ouvre une copie de `short-louvre-essai`, ajoute deux notes, envoie avec un faux Ollama qui fait l'une et passe l'autre ; vérifie les deux badges, une version, le compteur à 1 ; 👎 avec une phrase → la note revient « à faire » ; panneau : coupe l'IA → l'envoi suivant ne fait aucune requête au faux Ollama ; aucune erreur dans la console.
- [ ] **Step 2: Run** `node test-ui/ia.js` — Expected: FAIL (éléments absents).
- [ ] **Step 3: Implement**.
- [ ] **Step 4: Run** `node test-ui/ia.js` puis les anciens scripts `test-ui/send.js` et `test-ui/first.js` — Expected: tout passe.
- [ ] **Step 5: Commit** `"Interface de l'IA locale : badges, 👍/👎, compteur, panneau"`.

### Task 12: Vrai Ollama sur le PC de Tom, guide, installateur

**Files:**
- Modify: `README.md`, `app/package.json` (version 0.2.0)
- Create: `app/test-ui/ia-reel.js` (essai manuel, hors `npm test`)

- [ ] **Step 1: Ask Tom** (arrêt obligatoire) : installer Ollama (`winget install Ollama.Ollama`, source ollama.com, ~1 Go) et télécharger `qwen3:8b` (~5,2 Go) et `nomic-embed-text` (~270 Mo). Sans son oui, sauter aux Steps 4–5 et le noter.
- [ ] **Step 2: Run** `node test-ui/ia-reel.js` sur une copie de `short-louvre-essai` avec 5 notes simples (zoom, texte, bruitage, sous-titre, musique) — Expected : réponses JSON valides, au moins 3 notes faites localement, temps par note noté (si > 120 s en moyenne, essayer `qwen3:4b` et le noter comme décision).
- [ ] **Step 3: Record** dans le README le modèle retenu et le temps mesuré.
- [ ] **Step 4: Update** `README.md` : section « L'IA locale » (ce qu'elle fait, 👍/👎, panneau, où sont ses données, comment la couper).
- [ ] **Step 5: Run** `npm test` puis `npm run dist` — Expected : tests verts, `dist/Montage Setup 0.2.0.exe` créé.
- [ ] **Step 6: Commit** `"IA locale : guide et installateur 0.2.0"`.
