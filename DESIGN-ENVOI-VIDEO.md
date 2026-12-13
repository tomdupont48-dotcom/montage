# Envoyer une vidéo depuis l'iPhone — design court

Approuvé par Tom le 13/12/2026 (« Oui ça me va, les deux, construis-le »).

## Intention
Depuis l'iPhone : démarrer un nouveau montage avec des vidéos de la galerie (ou filmées), et ajouter une vidéo à un projet en cours, sans passer par le PC.

## Approches
1. **Retenue : envoi par morceaux (8 Mo) vers le serveur téléphone déjà en place, avec reprise.** Gros fichiers d'iPhone, connexion 4G qui coupe : on reprend à l'octet près.
2. Un seul envoi d'un bloc : échoue sur une coupure, tout recommence — écartée.
3. Passer par un cloud (iCloud, Drive) : compte et réglages en plus, et le cloud verrait les rushes — écartée.

## Ce qui est construit
- Écran projets du téléphone : « + Nouveau montage » → vidéos (galerie ou caméra), nom (proposé « short JJ-MM »), demande → « Envoyer et lancer » avec barre de progression → dossier `video-agent/edits/<nom>/` créé, vidéos rangées telles quelles, demande posée en note générale, premier montage lancé.
- Projet ouvert : « + Vidéo » → rangée dans `<projet>/rushes/` (jamais d'écrasement), puis Tom pose une note pour dire où l'utiliser.
- Projet sans vidéo montée : le téléphone propose « Lancer le montage » avec une demande.
- Sécurité : seulement des vidéos (extensions vidéo), nom de fichier nettoyé, seulement vers un projet récent ou un projet créé à l'instant ; morceau à une position fausse refusé.

## Contraintes
Rushes jamais modifiés ; gratuit ; rien de public ; textes en français.

## Laissé au constructeur
Taille des morceaux, limites, mise en page.
