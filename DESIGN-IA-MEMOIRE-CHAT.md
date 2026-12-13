# IA locale : mémoire et conversation — design court

Approuvé par Tom le 13/12/2026 (« Oui ça me va, construis-le »).

## Intention
Tom veut parler directement à l'IA locale dans l'appli Montage, et qu'elle ait une mémoire comme celle de Claude : des faits durables qu'il lui dit (« retiens que… »), relus à chaque fois.

## Approches
1. **Retenue : onglet « Parler à l'IA » + mémoire en fichiers au format de Claude.** Une conversation qui renvoie du JSON (réponse, changements de mémoire, notes à poser, proposition de passer à Claude). Simple, testable, cohérent avec le reste (l'IA ne fait que proposer, l'appli applique).
2. Mémoire dans une base (SQLite) : plus lourd, rien à gagner à cette taille.
3. Mémoire partagée en écriture avec Claude : risque de polluer la mémoire de Claude ; écartée, Tom a validé la lecture seule.

## Ce qui est construit
- **Mémoire** `ia-locale/memoire/` : un fichier `.md` par fait (frontmatter name, description, type gout|consigne|projet|reference ; corps avec Pourquoi / Comment l'appliquer) et un sommaire `MEMOIRE.md` régénéré. Mise à jour au lieu de doublon (même nom), effaçable.
- **Lecture seule de la mémoire de Claude** : les descriptions des souvenirs de type `feedback` (les goûts de Tom) du dossier mémoire de Claude.
- **Prompt des notes** : sa mémoire + les goûts tirés de la mémoire de Claude, en plus de l'existant.
- **Conversation** (onglet à côté des notes) : contexte = vidéo ouverte (transcription, instant regardé, réglages), sa mémoire, l'historique récent. Réponse JSON : `reponse`, `memoire` (ajouter / modifier / effacer), `notes` (instant, fin, texte), `claude` (proposer de passer la main). Les notes sont posées puis l'envoi est lancé ; « claude » affiche un bouton « Envoyer à Claude » que Tom choisit. Historique dans `.montage/chat.json`.
- **Panneau « IA locale »** : rubrique « Ce qu'elle a retenu », chaque souvenir modifiable et effaçable.
- **Claude** reçoit sa mémoire dans la partie « L'IA LOCALE DE L'APPLI » du prompt.

## Contraintes
Gratuit, local ; l'IA n'écrit rien elle-même (l'appli applique après vérification) ; IA coupée ou absente → l'onglet le dit, aucune requête ; textes en français ; tests verts.

## Laissé au constructeur
Limites de taille (souvenirs montrés au modèle, historique), formulations.
