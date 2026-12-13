# IA locale : mémoire et conversation — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Tom parle à l'IA locale dans l'appli ; elle retient ce qu'il lui demande dans une mémoire au format de Claude, et s'en sert partout.

**Architecture:** `lib/ia/memoire.js` (fichiers), `lib/ia/chat.js` (conversation JSON), prompts de `localpass.js` et `send.js` enrichis, IPC + onglet `renderer/chat.js`, rubrique mémoire dans `ia-panel.js`.

**Tech Stack:** Electron 45, Node 26 `node:test`, Ollama `/api/chat` (format json), Playwright.

**Spec:** `video-agent/tools/montage/DESIGN-IA-MEMOIRE-CHAT.md`

## Global Constraints
- Rien de payant, rien hors du PC ; l'IA ne fait que proposer du JSON, l'appli applique.
- Mémoire de Claude en lecture seule.
- IA coupée ou absente : aucune requête, l'onglet le dit.
- Textes de l'interface en français. `cd app && npm test` vert.

## Review Focus
1. Réponse de conversation illisible ou avec des champs faux → message clair, rien appliqué.
2. Nom de souvenir dangereux (« ../x », vide) → nom nettoyé, jamais d'écriture hors de `memoire/`.
3. Mémoire de Claude absente ou illisible → ignorée sans erreur.
4. Note proposée hors de la vidéo → refusée, pas posée.
5. Envoi déjà en cours quand la conversation pose des notes → notes posées, pas de second envoi.

---

### Task 1: Mémoire
**Files:** Create `app/lib/ia/memoire.js`; Test `app/test/ia-memoire.test.js`
**Produces:** `listMemoire(iaDir) → [{name, description, type, pourquoi, comment, file}]`, `saveMemoire(iaDir, {name?, description, type, pourquoi, comment}) → name` (même nom = mise à jour ; nom tiré de la description si absent ; slug [a-z0-9-], 60 max), `deleteMemoire(iaDir, name) → bool`, `memoireText(iaDir, max=40) → string`, `claudeGouts(dir = MONTAGE_CLAUDE_MEMORY || dossier mémoire de Claude) → [description]` (type feedback seulement).
- [ ] Tests : création + sommaire MEMOIRE.md ; mise à jour sans doublon ; effacement ; nom « ../x » reste dans memoire/ ; claudeGouts lit les feedback, dossier absent → [].
- [ ] Implémenter, tests verts, commit « Mémoire de l'IA locale ».

### Task 2: Mémoire dans les prompts
**Files:** Modify `lib/ia/localpass.js` (systemPrompt), `lib/send.js` (claudeExtra); Test `test/ia-localpass.test.js`, `test/send.test.js`
- [ ] Tests : le message système contient un souvenir et un goût de la mémoire de Claude ; le prompt de Claude contient « Sa mémoire » et le souvenir.
- [ ] Implémenter, commit « La mémoire sert aux notes et à Claude ».

### Task 3: Conversation
**Files:** Create `lib/ia/chat.js`; Modify `main.js`, `preload.js`; Test `test/ia-chat.test.js`
**Produces:** `chat({projectDir, iaDir, message, tVideo, settings}) → {reponse, memoire:[{action, name}], notes:[note], claude:bool, erreur?}` ; historique `.montage/chat.json` (20 derniers échanges au modèle). IPC `ia-chat`, `ia-chat-history`, `ia-memoire-list/save/delete`.
- [ ] Tests (faux Ollama) : « retiens que… » → souvenir créé ; demande de modif → note posée (version courante, instant validé) ; note hors vidéo refusée ; réponse illisible → erreur claire, rien appliqué ; IA coupée → aucune requête ; historique relu.
- [ ] Implémenter, commit « Conversation avec l'IA locale ».

### Task 4: Interface
**Files:** Create `renderer/chat.js`; Modify `index.html`, `styles.css`, `app.js`, `ia-panel.js`; Test `test-ui/ia.js`
- [ ] Onglets « Notes » / « Parler à l'IA » ; envoi d'un message ; notes posées → lance l'envoi si rien ne tourne ; bouton « Envoyer à Claude » quand elle le propose ; rubrique « Ce qu'elle a retenu » (modifier, effacer).
- [ ] Test UI : « retiens que… » → souvenir visible dans le panneau ; « zoome à 3 s » → nouvelle version ; aucune erreur console. Anciens tests UI verts.
- [ ] Commit, `npm run dist` 0.3.0, installer.
