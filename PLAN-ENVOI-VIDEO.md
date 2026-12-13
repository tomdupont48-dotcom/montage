# Envoyer une vidéo depuis l'iPhone — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** nouveau montage et ajout de vidéo depuis l'iPhone.
**Architecture:** `lib/remote/uploads.js` (début, morceaux, reprise, fin), route `PUT /up/<id>` dans `server.js`, actions téléphone `create-project`, `upload-begin`, `upload-status`, `upload-finish` ; écran téléphone.
**Spec:** `video-agent/tools/montage/DESIGN-ENVOI-VIDEO.md`

## Global Constraints
- Rien d'écrasé ; seulement des vidéos ; seulement vers un projet récent ou créé par le téléphone.
- `cd app && npm test` vert.

## Review Focus
1. Morceau envoyé deux fois ou à la mauvaise position → refusé, la reprise repart de la bonne position.
2. Nom de fichier ou de projet dangereux (« ../ », vide, réservé Windows) → nettoyé.
3. Fichier non vidéo → refusé.
4. Envoi abandonné → pas de fichier à moitié dans le projet.
5. Deux nouveaux montages du même nom → deux dossiers distincts.

### Task 1: Envois côté PC
**Files:** Create `lib/remote/uploads.js`; Modify `lib/remote/server.js`, `lib/remote/telephone.js`, `lib/actions.js`; Test `test/uploads.test.js`
- [ ] Tests : envoi en 3 morceaux → fichier identique ; reprise après coupure ; mauvaise position 409 ; non-vidéo refusé ; noms nettoyés ; pas d'écrasement ; projet créé unique et ajouté aux récents ; destination hors récents refusée.
- [ ] Commit.

### Task 2: Écran téléphone
**Files:** Modify `mobile/*`; Test `test-ui/telephone.js`
- [ ] « + Nouveau montage », « + Vidéo », « Lancer le montage » ; barre de progression ; reprise automatique.
- [ ] Test UI : nouveau montage depuis un fichier → projet créé → premier montage lancé → version ; ajout d'une vidéo dans un projet.
- [ ] Commit, 0.5.0, dist, installer.
