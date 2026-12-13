# Montage sur iPhone — design court

Approuvé par Tom le 13/12/2026 (« Oui ça me va, installe Tailscale aussi »). Chez lui et dehors ; iPhone.

## Intention
Utiliser l'appli Montage depuis l'iPhone : voir les versions, poser des notes, parler à l'IA locale, 👍/👎, Envoyer. Le PC fait tout le travail (rendu, IA, Claude).

## Approches
1. **Retenue : le PC sert une page web pensée pour le téléphone**, ajoutée à l'écran d'accueil de l'iPhone. Gratuit, pas d'App Store, une seule source de vérité (les fonctions de l'appli PC).
2. Appli iPhone native : compte développeur Apple payant (99 $/an) — écartée (rien de payant).
3. Recopier l'écran PC tel quel : inutilisable au doigt (souris, molette) — écartée.

## Ce qui est construit
- Serveur HTTP dans l'appli PC (port 47800, toutes les interfaces), ouvert seulement quand « Téléphone » est activé.
- Jumelage : bouton « Téléphone » → QR code d'un lien à usage unique (10 min) → l'iPhone reçoit un jeton d'appareil, gardé dans l'adresse (?t=) et le stockage de la page, envoyé à chaque requête. Appareils listés, révocables. Sans jeton valide : rien.
- Adresse du QR : celle de Tailscale (100.x) si présente — marche chez lui et dehors — sinon celle du Wi-Fi.
- Mêmes fonctions que l'appli PC (une seule table d'actions pour la fenêtre PC et le téléphone) ; journal et fin de travail poussés au téléphone en direct (SSE).
- Fichiers servis : seulement les vidéos et vignettes des projets récents de l'appli.
- Écran téléphone : liste des projets récents ; vidéo, choix de version ; bande de timeline au doigt avec vignettes et repères de notes ; « + Note ici » / note générale ; notes (état, badge IA/Claude, 👍/👎 avec phrase, réponse aux questions) ; Envoyer / Arrêter ; onglet « Parler à l'IA ». Plein écran depuis l'écran d'accueil.
- Tailscale installé sur le PC (winget) ; Tom installe l'appli iPhone et se connecte au même compte.

## Contraintes
Gratuit ; rien d'ouvert au public sur internet ; PC allumé avec Montage ouvert (sinon la page dit « PC injoignable ») ; textes en français ; couleurs douces de l'appli.

## Laissé au constructeur
Le port exact, la génération du QR code (bibliothèque libre), la mise en page.
