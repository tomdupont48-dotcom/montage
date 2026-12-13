# Montage sur iPhone — plan de construction

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** l'iPhone pilote l'appli Montage du PC (chez Tom et dehors via Tailscale).
**Architecture:** `lib/actions.js` (table d'actions commune IPC/téléphone), `lib/remote/server.js` (HTTP + jumelage + SSE + fichiers), `lib/remote/appareils.js` (jetons), page `mobile/` ; panneau « Téléphone » dans l'appli PC.
**Tech Stack:** Electron 45, Node 26 http, `qrcode` (MIT), Safari iOS.
**Spec:** `video-agent/tools/montage/DESIGN-TELEPHONE.md`

## Global Constraints
- Gratuit ; rien de public ; sans jeton valide → 401 et aucune donnée.
- Fichiers : seulement sous les projets récents (versions et `.montage/`).
- `cd app && npm test` vert ; textes en français.

## Review Focus
1. Lien de jumelage réutilisé ou expiré → refusé.
2. Chemin de fichier hors projets (`..`, autre disque) → 403.
3. Appareil révoqué → 401 immédiat, y compris le flux en direct.
4. Téléphone et PC qui envoient en même temps → un seul travail (déjà_en_cours).
5. Serveur coupé ou port pris → message clair dans le panneau, l'appli PC continue.

### Task 1: Actions communes + appareils + serveur
**Files:** Create `lib/actions.js`, `lib/remote/appareils.js`, `lib/remote/server.js`; Modify `main.js`; Test `test/remote.test.js`
**Produces:** `createActions({ getWin, broadcast, userData })` → `{ name: fn(...args) }` ; `appareils` : `newCode(file)`, `pair(file, code, nom) → token|null`, `check(file, token) → appareil|null`, `list`, `revoke` ; `startRemote({ port, actions, appareils file, allowFile(p), staticDir, onEvent })` → `{ url(ip), close, broadcast(type, ...args) }`.
- [ ] Tests : jumelage une fois ; code expiré ; 401 sans jeton ; POST /api/<action> ; action inconnue 404 ; fichier hors projets 403 ; Range 206 ; SSE reçoit job-done ; révoqué → 401.
- [ ] Commit.

### Task 2: Page téléphone
**Files:** Create `mobile/index.html`, `mobile/app.js`, `mobile/styles.css`, `mobile/manifest.json`, icône ; Test `test-ui/telephone.js`
- [ ] Projets récents, vidéo + versions, bande timeline, notes (+ ici / générale), verdicts, questions, Envoyer/Arrêter, conversation, en direct.
- [ ] Test UI : fenêtre 390×844 ; jumelage par le lien ; note posée → Envoyer → nouvelle version ; 👎 avec phrase ; message à l'IA. Aucune erreur console.
- [ ] Commit.

### Task 3: Panneau « Téléphone » dans l'appli PC + Tailscale
**Files:** Modify `renderer/index.html`, `renderer/app.js`, `styles.css`, `main.js`, `preload.js`, README ; Create `renderer/telephone.js`
- [ ] Interrupteur, QR code (Tailscale sinon Wi-Fi), appareils + révoquer, nouveau code, état du serveur.
- [ ] Commit, version 0.4.0, `npm run dist`, installer.
