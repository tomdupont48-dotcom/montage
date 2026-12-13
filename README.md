# Montage

Une appli Windows pour viser un moment précis de la vidéo, y écrire ce que tu veux, et laisser l'IA faire la modif : d'abord une **IA locale** gratuite sur ton PC, puis **Claude** pour ce qu'elle ne sait pas faire.

## Installer (une fois)

1. **Claude Code** (pour que Claude prenne le relais) : dans PowerShell,
   `irm https://claude.ai/install.ps1 | iex`, puis tape `claude` une fois pour te connecter, et quitte avec `/exit`.
2. **L'IA locale** : Ollama (`winget install Ollama.Ollama`) et ses modèles `qwen3:8b` et `nomic-embed-text` (le panneau « IA locale » de l'appli propose de les télécharger). Déjà installés sur ce PC.
3. **L'appli** : double-clique sur `app\dist\Montage Setup 0.7.0.exe`.
   Windows dit « éditeur inconnu » (l'appli n'est pas signée) : « Informations complémentaires » → « Exécuter quand même ».
   Une icône **Montage** apparaît sur le Bureau.

## Utiliser

- **Ouvrir un dossier** : le dossier d'un projet (rushes, ou montage déjà fait, par ex. `video-agent\edits\short-louvre`).
  S'il y a plusieurs vidéos montées, l'appli te demande laquelle suivre.
- **Viser** : clic sur la timeline = un instant ; glisser = un passage. Ctrl + molette pour zoomer, ← → image par image, Espace lecture/pause.
- **Écrire** : la note apparaît, Entrée pour valider. « + Note générale » pour une remarque sans instant.
- **Envoyer** : l'IA locale passe en premier sur chaque note et fait ce qu'elle sait avec ses outils. Claude fait le reste dans le même envoi, et pose une question (en orange) sur les notes floues. Une seule nouvelle version à chaque envoi. Chaque note faite porte un badge **IA locale** ou **Claude**.
- **👍 / 👎** : sur chaque note faite. Un 👎 demande une phrase (« Qu'est-ce qui ne va pas ? ») et renvoie la note à Claude au prochain envoi. Ce n'est jamais une interdiction : l'IA retient « ce n'était pas précisément ce que je voulais ».
- **Parler à l'IA** (onglet à côté des notes) : tu écris à l'IA locale en français. « Retiens que… », « à partir de maintenant… », « toujours… » → elle l'ajoute à sa mémoire. « Zoome plus fort ici » → elle pose la note et l'envoi part tout seul (à la fin du travail en cours s'il y en a un). Ce qu'elle ne sait pas traiter : un bouton « Envoyer à Claude ». « Qu'est-ce que tu as retenu ? » → la liste de sa mémoire.
- **Sa mémoire** : un fichier par souvenir dans `ia-locale/memoire/` (même format que la mémoire de Claude, avec un sommaire `MEMOIRE.md`). Visible, modifiable et effaçable dans le panneau « IA locale », rubrique « Ce qu'elle a retenu ». Elle lit aussi tes goûts dans la mémoire de Claude, sans pouvoir y écrire. Claude reçoit sa mémoire quand il prend le relais.
- **Téléphone** (bouton en haut) : allume l'accès et affiche un QR code. Scanne-le avec l'appareil photo de l'iPhone, puis dans Safari : Partager → « Sur l'écran d'accueil ». Sur le téléphone : projets récents, vidéo et bande à faire glisser au doigt, « + Note ici », 👍/👎, questions, Envoyer/Arrêter, « Parler à l'IA ». Le PC fait tout le travail : il doit rester allumé avec Montage ouvert. Chez toi par le Wi-Fi ; dehors grâce à Tailscale (gratuit, sur le PC et l'iPhone, même compte). Le QR code sert une seule fois (10 min) ; chaque appareil relié peut être coupé depuis le panneau.
- **Vidéos depuis le téléphone** : « + Nouveau montage » (écran des projets) → choisis ou filme tes vidéos, un nom, ta demande → « Envoyer et lancer » : le projet est créé dans `video-agent\edits\<nom>`, les vidéos y sont rangées telles quelles et le premier montage part. Dans un projet ouvert, « + Vidéo » range la vidéo dans `rushes\` et te propose une note pour dire où l'utiliser. L'envoi se fait par morceaux et reprend tout seul si la connexion coupe (garde l'appli ouverte pendant l'envoi).
- **Nouveau montage sur le PC** : bouton « Nouveau montage… » → choisis tes vidéos, un nom, ta demande → elles sont copiées dans `video-agent\edits\<nom>` (les originaux ne bougent pas) et le premier montage part.
- **Exporter** : sur le PC, « Exporter » (à côté de la version) enregistre la version affichée où tu veux (dossier Vidéos par défaut). Sur le téléphone, « ⬇︎ Exporter » → « Télécharger la vidéo » : elle arrive dans l'app Fichiers › Téléchargements ; de là, Partager › Enregistrer la vidéo pour la mettre dans Photos. L'export refuse d'écrire dans un dossier de projet (jamais de rush ni de version écrasés).
- **Panneau « IA locale »** (bouton en haut) : la couper ou l'allumer, son état, ses outils (ceux que Claude lui a appris compris), et ce qu'elle a compris de tes goûts (chaque goût peut être effacé). Le compteur en haut montre la part du travail faite sans Claude ce mois-ci.
- **Versions** : chaque correction donne v2, v3… (menu en haut). Les anciennes restent.
- **Pas encore de montage ?** L'appli affiche « Demander un montage » : coche les rushes, écris ta demande, envoie.

Tout est rangé dans un dossier caché `.montage` du projet (notes, versions, aperçus, journaux de Claude). Tes rushes ne sont jamais modifiés.
Ce que l'IA locale apprend (exemples, goûts, outils appris, réglages) est dans `video-agent\tools\montage\ia-locale`, commun à tous les projets. Pour un short, elle n'écrit que dans un bloc balisé `// <<IA-LOCALE>>` à la fin de `source/spec.js`.

## Mettre à jour l'appli (pour Claude)

`cd app`, `npm test`, puis `npm run dist` et réinstaller `dist\Montage Setup x.y.z.exe`. Essai à la main sans installer : `npm start`.
Vérifs pilotées : `node test-ui/drive.js <projet> <dossier captures> [script]` ; `MONTAGE_CLAUDE=<chemin>` force le CLI (ex. `test-ui\fake-claude.cmd`). Interface de l'IA locale : `node test-ui/ia.js` (faux Ollama, faux Claude, faux moteur). `MONTAGE_IA_DIR`, `MONTAGE_ENGINE`, `MONTAGE_ENGINE_FILE` redirigent ses dossiers.
