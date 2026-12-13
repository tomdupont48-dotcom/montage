# Appli « Montage » : design

Date : 13/12/2026. Écrit avec Tom.

## Pourquoi

Tom me demande ses montages dans le chat, puis on fait des allers-retours de corrections (l'acrosport : 5 versions). Décrire par écrit *où* une correction doit aller est lent et ambigu. L'appli lui permet de **viser un moment précis** de la vidéo et d'y écrire sa consigne. Claude fait la correction et la nouvelle version revient dans l'appli.

L'appli ne sert pas à monter soi-même : Tom écrit, Claude modifie.

## Ce que Tom voit et fait

1. **Ouvrir un projet** : il choisit un dossier sur son PC (sélecteur Windows). L'appli liste ce qu'il contient (rushes, images, sons) et les vidéos montées.
2. **Regarder une version** : un lecteur en haut. En dessous, une timeline avec des vignettes d'images, la forme d'onde du son, et les mots des sous-titres quand le projet les a. Zoom, curseur à l'image près, raccourcis lecture/pause et image par image.
3. **Écrire des notes** : un clic pose une note sur un instant, un glisser la pose sur un passage. Chaque note devient un repère sur la timeline et une ligne dans la liste des notes. Il peut en écrire plusieurs avant d'envoyer.
4. **« Envoyer à Claude »** : un bouton lance Claude en arrière-plan sur les notes « à faire ». Pendant ce temps, l'appli montre que ça travaille.
5. **Retour** :
   - une note claire est faite et passe en « fait » ;
   - une note floue passe en « question », en orange, avec la question de Claude écrite dessus. Tom répond sur la note et renvoie ;
   - la nouvelle version (v2, v3…) apparaît, avec les notes affichées au même instant. Tom peut revenir à une version précédente pour comparer.

États d'une note : à faire → en cours → fait | question.

**Premier montage depuis l'appli** : si le dossier n'a encore aucune vidéo montée, l'appli affiche à la place de la timeline une zone « Demander un montage ». Tom coche les rushes à utiliser (par défaut : tous), écrit sa demande en texte libre (« fais-moi un short sur l'histoire du Louvre, ton face caméra sobre »), et clique sur « Envoyer à Claude ». La demande est une note sans instant, qui suit les mêmes états. Si Claude a besoin de précisions, elle passe en « question », et Tom répond dessus. Le montage rendu devient v1, et on repasse en mode timeline et notes. Claude range le montage selon les habitudes du projet (`video-agent/edits/<nom>/` pour un face caméra…) et l'appli suit cette vidéo comme v1. Une note sans instant reste possible plus tard aussi, pour une remarque générale (« la musique est trop forte partout »).

## Décisions prises avec Tom

- **Viser sur la vidéo finie** pour commencer, pas sur de vraies pistes séparées. Ça marche pour tous ses types de projets (shorts face caméra comme films 3D). Les vraies pistes pour les shorts face caméra (morceaux de rush gardés, illustrations…) viendront plus tard si besoin.
- **Bouton « Envoyer à Claude »** qui lance Claude tout seul, plutôt que de passer par le chat.
- **Vrai logiciel Windows** avec sa fenêtre et son icône (Electron), plutôt qu'une page dans le navigateur.
- **Le premier montage aussi se demande depuis l'appli**, pas seulement les corrections.

## Approches envisagées (construction)

1. Page web locale (petit serveur Node + page dans le navigateur, éventuellement en mode application) : la plus simple et la plus rapide à corriger.
2. **Logiciel Electron (choisi par Tom)** : même code d'interface, dans sa propre fenêtre. Coûts acceptés : une appli d'environ 200 Mo, à refabriquer après chaque changement, et l'avertissement Windows « éditeur inconnu » au premier lancement (appli non signée).
3. Page claude.ai (comme « Mes publications ») : écartée, elle ne peut ni lire les dossiers ni lancer un montage.

## Contraintes

- Rien de payant en plus (voir la mémoire « pas de génération payante »). Le travail de Claude consomme l'abonnement Claude de Tom, accepté.
- Windows 11. Node 26 et ffmpeg 9.1 sont installés. **Claude Code en ligne de commande n'est pas installé** : à installer une fois (étape du plan).
- ffmpeg : ne pas utiliser `-c:a aac` (bloque ici), utiliser `aac_mf`.
- Les rushes sont des .MOV lourds (HEVC possible) : l'appli fabrique des aperçus légers (H.264, petite résolution) avec ffmpeg, mis en cache, pour que le lecteur et les vignettes soient fluides. Les originaux ne sont jamais modifiés.
- Tout reste en local. Aucun envoi de vidéo à un service extérieur.
- Interface en français, style sobre (cf. goûts de Tom : textes épurés, couleurs douces).

## Ce que Claude lancé en arrière-plan doit avoir

- Lancé avec `claude -p` dans le dossier `C:\Users\FlowUP\Desktop\video tiktok`, pour hériter de CLAUDE.md, de la mémoire et des skills (editing, short-editing…).
- Il reçoit : le chemin du projet, la version visée, les notes « à faire » (instants en secondes, texte, réponses de Tom aux questions précédentes).
- Il doit : faire les modifications avec les outils du projet, rendre une nouvelle version, écrire pour chaque note « fait » ou « question » (avec le texte de la question), sans jamais écraser une version existante.
- Permissions : il doit pouvoir lire et écrire des fichiers et lancer des rendus (node, python, ffmpeg) sans qu'on le lui demande. Le plus étroit qui marche (liste d'outils autorisés), pas un contournement global.
- Une seule tâche à la fois par projet. Un bouton « Arrêter » coupe la tâche en cours.
- Le journal de la tâche est gardé dans le projet pour pouvoir comprendre un échec. L'appli affiche « échec » proprement si Claude plante.

## Données dans le dossier du projet

Un sous-dossier `.montage/` dans le projet choisi :
- `notes.json` : les notes (id, version, début, fin ou rien, texte, état, question, réponse, dates) ;
- `versions/` : registre des versions (v1, v2… → fichier mp4, date, notes traitées) ;
- `cache/` : aperçus légers, vignettes, forme d'onde ;
- `logs/` : journaux des tâches Claude.

Versions : au premier lancement sur un projet, la vidéo montée existante devient v1. Où la trouver : `output/*.mp4` (shorts face caméra, `edits/<nom>/`) ou `out/*.mp4` (films, `films/<nom>/`). S'il y en a plusieurs, Tom choisit laquelle suivre.

Sous-titres : quand `assets/timeline.json` existe (shorts face caméra), ses `words` (text, start, end, en temps de la vidéo finie) s'affichent sur la timeline.

## Non-objectifs

- Monter soi-même dans l'appli (couper, déplacer, ajouter du texte).
- Les vraies pistes séparées (plus tard).
- Publier depuis l'appli (il y a /publish et « Mes publications »).
- Mac, mobile, plusieurs utilisateurs.

## Anti-objectifs (échec même si ça « marche »)

- Une note floue faite au hasard au lieu d'une question.
- Une version précédente écrasée ou un rush original modifié.
- Une note dont on ne sait plus si elle a été faite.
- Un lecteur qui saccade ou ne lit pas les .MOV.

## Laissé au constructeur

Structure du code, librairie de forme d'onde, format exact des JSON, mise en page fine, raccourcis clavier, façon de créer le raccourci Bureau et l'icône.
