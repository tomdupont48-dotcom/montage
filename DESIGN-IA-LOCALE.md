# Appli « Montage » : l'IA locale qui apprend — design

Date : 13/12/2026. Écrit avec Tom. Suite de `DESIGN.md` (appli de base, déjà construite).

## Pourquoi

1. **Économiser l'abonnement Claude** : la majorité des allers-retours sont de petites corrections (un zoom, un texte, un son) qui n'ont pas besoin de Claude.
2. **Une IA spécialisée dans le montage de Tom, qui progresse** : elle apprend de ses erreurs, de ce que Tom valide, et du travail de Claude quand il prend le relais.

**Règle demandée par Tom : l'IA locale fait tout.** Chaque demande passe d'abord chez elle. Claude ne prend le relais que sur ce qu'elle ne sait pas encore faire, et elle apprend de ce qu'il a fait pour savoir le faire la fois suivante. Au début, elle passera beaucoup la main ; plus elle a d'outils et d'exemples, moins elle la passe.

## Ce que Tom voit

- Rien ne change pour écrire les notes ni pour cliquer « Envoyer ». L'appli choisit qui fait chaque note.
- Chaque note faite porte un petit badge : **IA locale** ou **Claude**.
- Chaque note faite (par l'une ou l'autre) a deux boutons : **👍 Bon** / **👎 Pas bon**. Sur 👎, une case « Qu'est-ce qui ne va pas ? » (une phrase). La note repart alors automatiquement chez Claude, avec la phrase de Tom.
- Un petit compteur « IA locale : 12 notes faites, 9 👍 » pour voir qu'elle progresse.
- Un interrupteur dans l'appli pour couper l'IA locale (tout part alors chez Claude, comme aujourd'hui).

## Fonctionnement

### 1. L'aiguillage

Pour chaque envoi, **l'IA locale passe en premier sur toutes les notes**, quel que soit le projet, premier montage compris. Pour chaque note, elle a trois réponses possibles :
- **je fais** : elle donne ses opérations, l'appli les vérifie, les applique et fait le rendu ;
- **je fais une partie** : elle fait ce qu'elle sait et décrit ce qui reste ; le reste part chez Claude ;
- **je ne sais pas faire** : il manque un outil, ou elle n'est pas assez sûre ; la note part chez Claude avec sa raison.

Une note part aussi chez Claude quand : ses opérations sont refusées par l'appli, le rendu plante, ou Tom met 👎 (la note repart chez Claude avec sa phrase).

Les deux peuvent travailler dans le même envoi : l'IA locale d'abord, puis Claude sur le reste, puis un seul rendu final. Une seule nouvelle version par envoi.

Ce que ça donne au départ, honnêtement :
- **shorts face caméra, corrections** : elle a des outils dès le premier jour, elle en fera une bonne partie ;
- **shorts face caméra, premier montage** : le moteur fait déjà seul la transcription, les coupes et les sous-titres ; elle choisit les zooms, textes, images et bruitages phrase par phrase avec ses outils. Les choses qu'elle n'a pas (chercher une image, écrire une animation nouvelle) partent chez Claude ;
- **3D (Blender, Unreal) et autres projets** : aucun outil au départ, donc tout part chez Claude. Mais à chaque fois, Claude lui laisse sa recette et, quand c'est possible, un nouvel outil (par exemple « déplacer la caméra », « relancer le rendu d'un plan »). Elle prend ces projets en charge petit à petit.

### 2. La boîte à outils

L'IA locale n'écrit jamais de code et ne touche jamais aux fichiers directement. Elle répond avec une liste d'**opérations** (du JSON), que l'appli vérifie puis applique à `source/spec.js`. Ensuite le moteur de rendu refait la vidéo, sans IA : `node .claude/skills/short-editing/engine/short.mjs all <projet>`.

Outils de départ pour les shorts face caméra, déduits du format réel de `spec.js` (zoom.keys, scenes/board/items label et img, sfx, music, captions) :
- zoom : ajouter, modifier ou supprimer un zoom (instant, force, durée) ;
- texte à l'écran : ajouter, modifier ou supprimer (texte, taille, couleurs, position, instant) ;
- image : ajouter, déplacer, changer la taille, retirer (images déjà dans `assets/`) ;
- bruitage : ajouter, retirer, changer le volume ;
- musique : volume, décalage ;
- sous-titres : corriger un mot (`replace`), mettre un mot en valeur (`emph`), les masquer sur un passage.

Les instants des notes sont dans la vidéo montée. Le `spec.js` est en temps du rush : l'appli fait la conversion avec `assets/timeline.json` (`keeps`). L'IA locale ne voit que des instants de la vidéo montée.

**La boîte grandit, c'est le cœur de l'apprentissage** : chaque fois que Claude fait une note parce qu'un outil manquait, il doit, quand c'est faisable, ajouter cet outil (un petit fichier : nom, description pour l'IA, fonction qui modifie le spec, et son test). L'appli le charge au prochain lancement et le montre dans une liste « Outils de l'IA locale ». Un outil ajouté n'est actif que si son test passe.

### 3. Comment elle apprend

Elle n'est pas réentraînée : un petit modèle ne se reprogramme pas sur un PC. Elle apprend par une **bibliothèque d'exemples** qu'elle relit avant chaque travail : les exemples qui ressemblent le plus à la note en cours lui sont montrés.

Un exemple contient :
- la consigne de Tom ;
- le contexte : les mots prononcés autour de l'instant visé, les réglages existants à cet endroit ;
- les opérations faites ;
- qui les a faites (IA locale ou Claude) ;
- le verdict de Tom (👍, 👎 avec sa phrase, ou rien) ;
- pour un 👎, ce qui a été fait ensuite à la place.

Sources d'exemples :
- **Son propre travail** : chaque note qu'elle fait devient un exemple. Il compte comme bon s'il reçoit 👍.
- **Le travail de Claude** : quand Claude fait une note, sur n'importe quel projet, il écrit aussi dans `result.json` sa **recette**, c'est-à-dire les mêmes changements traduits en opérations de la boîte à outils, ou « outil manquant : … ». L'appli compare aussi le `spec.js` avant et après, pour contrôler la recette. Ces exemples sont les plus précieux : c'est exactement ce qu'elle ne savait pas faire.
- **Les corrections de Tom** : sur 👎, l'exemple garde côte à côte ce qu'elle a fait, la phrase de Tom, et ce que Claude a fait ensuite.

**Règle demandée par Tom : un 👎 n'est jamais une interdiction.** Un 👎 veut dire « pas précisément ce que je voulais, cette fois-ci », pas « n'utilise plus jamais ça ». Concrètement :
- un 👎 ne désactive jamais un outil, et n'efface jamais les exemples 👍 du même outil ;
- la leçon est gardée comme une **comparaison** : « pour "zoom plus fort ici", 1,35 était trop ; Claude a mis 1,2 et Tom a validé » ;
- l'IA locale voit à la fois des exemples réussis et des exemples corrigés proches de la demande, pour comprendre la nuance (de combien, à quel moment, dans quel contexte) ;
- des **préférences générales** (« Tom aime plutôt les zooms doux ») ne sont tirées que de plusieurs corrections qui vont dans le même sens. Elles sont formulées en « plutôt / souvent », jamais en « jamais / toujours », et sont visibles et effaçables par Tom dans l'appli.

### 4. Le modèle

- Ollama sur le PC de Tom (gratuit, local). Matériel : AMD Radeon RX 9060 XT, 16 Go de RAM, Ryzen 5 5600.
- Modèle : un modèle de 7-9 milliards de paramètres qui sait répondre en JSON (Qwen3 8B par exemple), à confirmer par un test sur ce PC. C'est un téléchargement d'environ 5 Go : à faire avec l'accord de Tom.
- Recherche des exemples proches : un petit modèle d'« embeddings » d'Ollama (environ 300 Mo), avec repli sur une recherche par mots si absent.

## Décisions prises avec Tom

- Approche 3 : IA locale gratuite et Claude, avec un carnet commun.
- L'IA locale fait tout en premier ; Claude ne prend le relais que sur ce qu'elle ne sait pas faire, et lui laisse recette et nouvel outil.
- Elle apprend en analysant le travail de Claude quand il prend le relais.
- Retour de Tom : 👍 / 👎 avec une phrase. 👎 = « pas précisément ce que je voulais », jamais une interdiction.

## Approches envisagées

1. IA locale seule (Ollama) : gratuite, mais limitée aux petites corrections sur les shorts face caméra.
2. Claude léger (Haiku) pour les petites corrections : plus fiable, mais consomme encore l'abonnement et n'est pas une IA à part.
3. **Les deux avec aiguillage (choisie)** : économie maximale, pas de blocage quand c'est trop dur, apprentissage par l'exemple.

## Contraintes

- Rien de payant. Tout tourne en local, et rien n'est envoyé à un service extérieur par l'IA locale.
- Les règles de `DESIGN.md` restent : rushes jamais modifiés, versions jamais écrasées, une seule tâche à la fois par projet.
- L'IA locale ne lance aucune commande et n'écrit aucun fichier : l'appli applique ses opérations après vérification (schéma, instants dans la vidéo, fichiers d'images existants).
- Avant d'appliquer ses opérations, l'appli garde une copie du `spec.js`. Si le rendu échoue, elle remet le `spec.js` d'avant et la note part chez Claude.
- ffmpeg : `aac_mf`, jamais `aac`.

## Où vivent les données

- Bibliothèque d'exemples, préférences et outils ajoutés : **communs à tous les projets**, dans `video-agent/tools/montage/ia-locale/` (exemples.jsonl, preferences.json, outils/). C'est ce qui fait qu'elle progresse d'un projet à l'autre.
- Par projet, dans `.montage/` : qui a fait chaque note, le verdict, et les copies de `spec.js` avant chaque passage de l'IA locale.

## Non-objectifs

- Réentraîner le modèle (fine-tuning).
- Que l'IA locale écrive du code ou lance des commandes elle-même : elle passe toujours par des outils vérifiés.
- Qu'elle aille chercher des images sur internet.

## Anti-objectifs

- Un 👎 qui fait disparaître un outil ou un style que Tom aime le reste du temps.
- Une note abîmée par l'IA locale sans repasser chez Claude.
- Un `spec.js` laissé cassé.
- Une IA locale qui monopolise le PC pendant des minutes pour une petite note (temps à mesurer ; au-delà, la note part chez Claude).

## Laissé au constructeur

Format exact des opérations et des exemples, nombre d'exemples montrés, seuil de confiance, choix final du modèle après test sur ce PC, mise en page des boutons et du compteur.
