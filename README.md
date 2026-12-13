# Montage

Une appli Windows pour viser un moment précis de la vidéo, y écrire ce que tu veux, et laisser Claude faire la modif.

## Installer (une fois)

1. **Claude Code** (pour le bouton « Envoyer à Claude ») : dans PowerShell,
   `irm https://claude.ai/install.ps1 | iex`, puis tape `claude` une fois pour te connecter, et quitte avec `/exit`.
2. **L'appli** : double-clique sur `app\dist\Montage Setup 0.1.0.exe`.
   Windows dit « éditeur inconnu » (l'appli n'est pas signée) : « Informations complémentaires » → « Exécuter quand même ».
   Une icône **Montage** apparaît sur le Bureau.

## Utiliser

- **Ouvrir un dossier** : le dossier d'un projet (rushes, ou montage déjà fait, par ex. `video-agent\edits\short-louvre`).
  S'il y a plusieurs vidéos montées, l'appli te demande laquelle suivre.
- **Viser** : clic sur la timeline = un instant ; glisser = un passage. Ctrl + molette pour zoomer, ← → image par image, Espace lecture/pause.
- **Écrire** : la note apparaît, Entrée pour valider. « + Note générale » pour une remarque sans instant.
- **Envoyer à Claude** : il fait les notes claires, et pose une question (en orange) sur celles qui sont floues. Réponds sur la note, et renvoie.
- **Versions** : chaque correction donne v2, v3… (menu en haut). Les anciennes restent.
- **Pas encore de montage ?** L'appli affiche « Demander un montage » : coche les rushes, écris ta demande, envoie.

Tout est rangé dans un dossier caché `.montage` du projet (notes, versions, aperçus, journaux de Claude). Tes rushes ne sont jamais modifiés.

## Mettre à jour l'appli (pour Claude)

`cd app`, `npm test`, puis `npm run dist` et réinstaller `dist\Montage Setup x.y.z.exe`. Essai à la main sans installer : `npm start`.
Vérifs pilotées : `node test-ui/drive.js <projet> <dossier captures> [script]` ; `MONTAGE_CLAUDE=<chemin>` force le CLI (ex. `test-ui\fake-claude.cmd`).
