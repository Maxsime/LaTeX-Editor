# Décisions techniques

Ce journal consigne les décisions qui complètent ou modifient la pile imposée (`SPEC.md` §4), ainsi que les choix internes susceptibles d'être remis en question. Chaque entrée indique la date, le contexte, la décision et les alternatives écartées.

## 2026-10-26 — SeaweedFS remplace MinIO pour le stockage objet

Contexte. `SPEC.md` §4 impose MinIO. Fin 2025, MinIO a cessé de publier les images Docker de son édition communautaire, puis archivé le dépôt source. Conserver MinIO imposerait de figer une image sans correctifs de sécurité ou de la reconstruire soi-même.

Décision. Le stockage objet est assuré par SeaweedFS (`chrislusf/seaweedfs`, licence Apache-2.0) en mode `server -s3`. Le code ne dépend que de l'API S3, via `@aws-sdk/client-s3`, et ne contient aucune référence propre au fournisseur. Les variables d'environnement sont nommées `S3_*` et non `MINIO_*`.

Alternatives écartées. Garage : solide, mais exige d'appliquer une topologie de cluster par commande après le premier démarrage, ce qui contredit « aucune intervention manuelle ». RustFS : trop jeune. MinIO figé : risque de sécurité non maîtrisé.

## 2026-10-26 — Schémas partagés écrits avec `zod/mini`

Contexte. `packages/shared` est importé par le navigateur. Zod dans sa forme classique ajoute environ 90 kB gzip au bundle dès qu'un seul schéma est importé.

Décision. Les schémas de `packages/shared` utilisent `zod/mini` (API fonctionnelle, arborescente). Le coût dans le bundle tombe à environ 9 kB gzip pour le paquet entier. Les services serveur peuvent utiliser la forme classique pour leurs schémas internes.

Alternatives écartées. Zod classique partout : poids du bundle. Validation manuelle côté client : contraire à la règle de validation aux frontières.

## 2026-10-26 — Bibliothèques complétant la pile

- Internationalisation : `i18next`, `react-i18next`, `i18next-browser-languagedetector`. Bibliothèques les plus maintenues de l'écosystème React ; catalogues typés à partir du français, langue de référence.
- Métriques Prometheus : `prom-client`, un registre par service.
- Client Valkey : `ioredis` 5, déjà requis par l'extension Redis de Hocuspocus et compatible avec BullMQ.
- Client PostgreSQL : `postgres` (postgres.js), pilote recommandé par Drizzle, sans dépendance native.

## 2026-10-26 — Versions d'outillage

- TypeScript 6.0 et non 7.0 : `typescript-eslint` 8 ne prend pas encore en charge TypeScript 7 (pair `<6.1.0`).
- Playwright 1.63 : version dont les navigateurs sont préinstallés dans l'environnement de développement ; la CI installe Chromium elle-même.

## 2026-10-26 — Démarrage et exploitation des services

- Les migrations sont appliquées par `api` au démarrage, sous verrou consultatif PostgreSQL : plusieurs instances peuvent démarrer simultanément sans migrer deux fois.
- Le bucket S3 est créé par `api` au démarrage s'il n'existe pas, plutôt que par un conteneur d'initialisation.
- Chaque service expose `live` (processus vivant) et `ready` (dépendances joignables) ; le contrôle de santé Docker utilise `ready`.
- `collab` refuse toute authentification WebSocket tant que le contrôle d'accès (J5) n'existe pas : le service échoue fermé.
- Les conteneurs Node utilisent l'init de Docker (`init: true`, tini) pour relayer `SIGTERM`, plutôt qu'un paquet installé dans l'image.
- Les images de production sont produites par une installation `--prod` hors ligne à partir du lockfile, en conservant l'arborescence du monorepo. `pnpm deploy` a été écarté : sans injection des paquets du workspace, il résout les dépendances hors lockfile.

## 2026-10-26 — Routage de l'interface

TanStack Router est utilisé en routes déclarées dans le code, sans génération de fichier. Le passage au routage par fichiers sera réévalué quand l'arborescence des routes grandira (J1, J2).

## 2026-10-26 — Validation des requêtes sans `fastify-type-provider-zod` (J1)

Contexte. Le plan du J1 prévoyait `fastify-type-provider-zod`. Ce fournisseur suppose les schémas Zod classiques, alors que `packages/shared` est écrit en `zod/mini` pour le poids du bundle.

Décision. Chaque route valide ses entrées par une aide `parse(schema, valeur)` (`apps/api/src/http/validate.ts`) qui lève une erreur `VALIDATION_FAILED` portant une clé i18n par champ. Aucune route ne lit un corps, une requête ou un paramètre non validé.

Alternatives écartées. Dupliquer les schémas en Zod classique côté serveur : deux sources de vérité. Schémas JSON de Fastify : pas de types partagés avec le client.

## 2026-10-26 — Fichiers texte et binaires, empreintes (J1)

- Un fichier est texte si son extension est connue, s'il est en UTF-8 valide sans octet nul et s'il pèse au plus 4 Mio. Sinon il est binaire. Un fichier texte dans un autre encodage (Latin-1) reste binaire avec un avertissement : le convertir changerait son empreinte.
- Le contenu texte est décodé avec `ignoreBOM`, ce qui conserve la marque d'ordre, les CRLF et l'absence de saut de ligne final : l'aller-retour Yjs restitue les octets exacts.
- Les binaires sont adressés par SHA-256 sous `blobs/<empreinte>`. Une ligne `blobs` n'est écrite qu'après l'objet : une ligne garantit l'objet, un objet sans ligne n'est qu'un déchet ramassé au J6.
- `materializeProject` stocke aussi le contenu texte en blobs, pour produire le manifeste `{chemin: empreinte}` de `SPEC.md` §6.2. L'export, puis la compilation et l'historique, lisent tous ce manifeste.

## 2026-10-26 — Sessions, CSRF et limitation de débit (J1)

- Session côté serveur, jeton de 256 bits dans le cookie `__Host-galley_session`, seule son empreinte est en base. Expiration glissante, prolongée au plus une fois par heure pour éviter une écriture par requête.
- CSRF : jeton par session exigé dans `X-CSRF-Token` sur toute requête modifiante, plus une vérification de l'en-tête `Origin` quand il est présent.
- La connexion est limitée à 10 tentatives par minute et par couple (adresse, identifiant) ; l'inscription et l'installation à 10 par minute et par adresse. Compter par adresse seule bloquait une salle entière derrière un même NAT. Compteurs dans Valkey.
- Premier administrateur : code d'installation à usage unique, partagé entre instances par Valkey, affiché dans les journaux tant qu'aucun compte n'existe.

## 2026-10-26 — Fichiers des utilisateurs servis sur l'origine de l'application (J1)

Contexte. Les fichiers d'un projet sont servis par `/api/projects/:id/files/:fileId/content`, donc sur la même origine que l'application. Un fichier HTML ou SVG déposé pourrait s'y exécuter comme une page.

Décision. Seuls les images matricielles, les PDF et les types `text/*` sont servis en ligne, avec une CSP `sandbox; default-src 'none'` (sans `sandbox` pour les PDF, que les visionneuses n'affichent pas sous ce régime mais qui n'exécutent pas de script de page). Tout le reste est téléchargé. Caddy pose sa CSP avec l'opérateur `?`, qui laisse en place celle, plus stricte, de l'API.

Alternative écartée. Un domaine distinct pour les contenus : plus sûr encore, mais impose une seconde configuration DNS et TLS. À réévaluer au J10 pour l'hébergement public.

## 2026-10-26 — Interface du J1

- Zustand pour l'état d'interface (filtres et sélection du tableau de bord, état de l'arborescence, avertissements d'import) ; TanStack Query pour les données serveur.
- Routage toujours déclaré dans le code : sept routes, la génération de fichiers n'apporte rien encore.
- Modèles intégrés (vide, article) définis dans `apps/api/src/projects/templates.ts` plutôt que dans un dossier `templates/` : deux fichiers ne justifient pas une copie de plus dans l'image.

## 2026-10-26 — Archive de référence des tests d'import (J1)

L'export Prism réel fourni par Maxime reste privé et n'est pas versionné, le dépôt étant public. La CI utilise `fixtures/archives/reference-report.zip`, produite de façon déterministe par `build_reference.py` au même format (entrées de dossiers explicites, modes Unix, classe locale, figures PNG et PDF, `.bib`, fichiers CRLF, BOM, sans saut de ligne final et Latin-1). Le test d'intégration rejoue l'aller-retour sur une archive privée désignée par `GALLEY_PRIVATE_ARCHIVE` quand elle est fournie.

## 2026-10-26 — Accès de collab à PostgreSQL, paquet `packages/db` (J2)

Contexte. `collab` doit authentifier chaque connexion par le cookie de session et persister les états Yjs (SPEC §6.2).

Décision. Le schéma Drizzle, le client, la consultation des sessions et les migrations quittent `apps/api` pour `packages/db`, partagé par `api` et `collab`. Seule l'API applique les migrations au démarrage ; `collab` attend que l'API soit saine dans `compose.yaml`.

Alternative écartée. Un `collab` sans base, passant par des routes internes de l'API : deux allers-retours par connexion et une dépendance circulaire, l'API devant aussi demander à `collab` l'état vivant des documents.

## 2026-10-26 — Écritures de l'API dans les documents ouverts (J2)

L'API ne réécrit plus jamais l'état d'un document existant. Le remplacement d'un fichier texte, la recherche-remplacement et la suppression passent par trois routes internes de `collab` (`flush`, `replace`, `close`), protégées par `COLLAB_INTERNAL_TOKEN` et jamais relayées par Caddy, qui ne transmet à `collab` que les mises à niveau WebSocket. Le remplacement applique un différentiel préfixe-suffixe pour préserver les curseurs hors de la zone modifiée. Quand `collab` est injoignable, personne ne peut éditer : l'API lit et écrit alors directement l'état stocké.

## 2026-10-26 — Grammaire LaTeX de l'éditeur (J2)

Contexte. Le plan prévoyait d'évaluer `codemirror-lang-latex` 0.6.1 (grammaire Lezer, repli, complétion, linter).

Décision. Paquet écarté : son README indique qu'il est dérivé de la grammaire Lezer d'Overleaf. Même sous licence compatible (AGPL-3.0-or-later), l'intégrer reviendrait à reprendre du code d'Overleaf, ce que `CLAUDE.md` interdit. L'éditeur utilise le mode `stex` de `@codemirror/legacy-modes` (MIT) pour la coloration, un service de repli maison (`apps/web/src/editor/folding.ts`) pour les environnements et les sections, et un mode BibTeX maison.

Conséquence. Pas d'arbre syntaxique LaTeX côté client : le plan, les labels et les définitions viennent de `packages/latex-index`, côté serveur. Une grammaire Lezer propre au projet pourra remplacer `stex` plus tard sans toucher au reste.

## 2026-10-26 — Recherche par expressions régulières côté serveur (J2)

Les expressions régulières saisies par l'utilisateur s'exécutent dans l'API. Le moteur `RegExp` de JavaScript peut y prendre un temps exponentiel (`(a+)+$`) et bloquer le processus. La recherche utilise `re2js` 2.8.6, portage JavaScript pur de RE2 en temps linéaire, sans module natif. Les références arrière ne sont pas prises en charge ; une expression invalide renvoie `INVALID_PATTERN`.

## 2026-10-26 — Poids du module d'édition (J2)

Le module chargé à l'ouverture d'un projet (CodeMirror 6, Yjs, `y-codemirror.next`, client Hocuspocus) pèse environ 165 kB gzip, au-delà du seuil de 100 kB de `CLAUDE.md`. Il est indispensable à l'édition et chargé à la demande (`React.lazy`) : le tableau de bord n'en paie pas le coût, son paquet principal ne grossit que de 6 kB.

## 2026-10-27 — Bac à sable de compilation (J3)

Contexte. SPEC §6.3 impose une compilation sans réseau, sans privilèges, avec limites de temps, de mémoire, de disque et de processus et un environnement vidé. La spec préfère bubblewrap à un conteneur par compilation.

Décision. Chaque compilation tourne sous `bwrap` (paquet Debian `bubblewrap`) dans le conteneur `compiler`, par un utilisateur non privilégié : nouveaux espaces de noms (réseau compris), environnement vidé, vue minimale du système de fichiers, limites `RLIMIT_AS`, `RLIMIT_NPROC`, `RLIMIT_FSIZE`, durée murale et taille de `/out` surveillée. Pour que `bwrap` crée ses espaces de noms sous Docker, le conteneur reçoit `infra/compiler/seccomp.json` (profil par défaut de Moby, Apache-2.0, augmenté d'une règle sans condition de capacité pour `unshare`, `clone` (drapeaux d'espaces de noms compris), `mount`, `umount2`, `pivot_root` et `setns`) et `systempaths=unconfined`. Il garde `cap_drop: [ALL]`, `no-new-privileges` et une racine en lecture seule. Au démarrage, le worker vérifie le bac à sable (`checkSandbox`) et refuse de démarrer s'il ne fonctionne pas, plutôt que d'échouer à chaque compilation.

Alternatives écartées. Conteneur éphémère par compilation via un proxy de socket Docker : 300 à 800 ms de plus par compilation, contraire à l'objectif de recompilation à chaud, et accès du worker au démon Docker. gVisor ou Firecracker : dépendance de l'hôte, hors de portée d'une instance installée par `docker compose up`.

## 2026-10-27 — Image du worker de compilation (J3)

L'image part de `texlive/texlive:latest-full`, épinglée par empreinte (TeX Live 2026, publiée le 2026-10-25) : le millésime ne change que par une modification volontaire du `Dockerfile` (procédure dans `docs/operations.md`). Node.js 22 y est copié depuis l'image officielle `node:22` sur base Debian, de même glibc, plutôt qu'installé par un dépôt tiers. Le cache de polices de LuaLaTeX est construit à la construction de l'image. L'image dépasse 7 Gio : la CI ne la met pas en cache (limite de 10 Gio par dépôt).

## 2026-10-27 — Analyse des journaux LaTeX (J3)

`packages/latex-log` est écrit pour le projet. Les analyseurs existants sont soit liés à Overleaf (`latex-log-parser`, code d'Overleaf, interdit par `CLAUDE.md`), soit abandonnés et sans prise en charge de `-file-line-error`, de Biber ni de latexmk. Le module est pur et testé sur des journaux réels capturés dans l'image du worker (`src/__fixtures__/`).

## 2026-10-27 — Visionneuse PDF et marqueurs d'erreurs (J3)

- `pdfjs-dist` 6.4 (Apache-2.0), composant `PDFViewer` de pdf.js : rendu, couche de texte, liens, zoom. Le module de la visionneuse pèse environ 179 kB gzip et le worker pdf.js 376 kB gzip, au-delà du seuil de 100 kB. Aucune alternative maintenue n'affiche un PDF sans pdf.js ; les deux sont chargés à la demande avec le premier PDF, le reste de l'interface n'en paie pas le coût.
- `@codemirror/lint` 6.9 (MIT, quelques kB) pour les marqueurs de gouttière, alimentés par la dernière compilation et non par un linter du client.

## 2026-10-27 — Rétention des compilations (J3)

Le plan prévoyait de garder les trois dernières compilations réussies. Sont gardées en fait les trois dernières compilations terminées, quel que soit leur résultat, plus la dernière qui a produit un PDF si elle est plus ancienne : un projet en erreur garde ainsi son journal récent et l'interface continue d'afficher le dernier PDF. Le reste est supprimé du stockage et de la base à chaque fin de compilation.

## 2026-10-27 — Modèle « vide » (J3)

Un document sans contenu ne produit aucun PDF (« No pages of output »). Le modèle vide contient donc une ligne de texte, pour qu'un projet neuf compile dès son ouverture.

## 2026-10-27 — AppArmor et bac à sable de compilation (J3)

Contexte. Sur un hôte qui applique AppArmor (Ubuntu, dont le runner de la CI), le profil `docker-default` interdit tout montage dans le conteneur. `bwrap` ne peut alors pas préparer son système de fichiers (« Failed to make / slave: Permission denied ») et le worker refuse de démarrer. Docker Desktop n'est pas concerné.

Décision (Maxime, 2026-10-27). Le seul conteneur `compiler` tourne avec `apparmor=unconfined`. Le confinement des compilations reste assuré par `bwrap` (espaces de noms, réseau coupé, vue minimale du système de fichiers, limites), le conteneur gardant `cap_drop: [ALL]`, `no-new-privileges`, le profil seccomp restreint et une racine en lecture seule. Les autres services gardent le profil par défaut.

Alternatives écartées. Profil AppArmor dédié : plus strict, mais à charger sur l'hôte par l'administrateur (`apparmor_parser`), ce qui casse l'installation par `docker compose up` seul. Conteneur éphémère par compilation : 300 à 800 ms de plus par compilation et accès du worker au démon Docker (voir l'entrée sur le bac à sable).

## 2026-10-27 — SyncTeX (J4)

Contexte. SPEC §3.3 et §6.5 : aller du PDF au source et inversement, en moins de 200 ms par requête.

Décision. Le binaire `synctex` de TeX Live répond aux requêtes, dans le worker, sous le même `bwrap` que la compilation (le fichier `.synctex.gz` vient d'un document non fiable), avec le seul cache de la compilation monté en lecture seule. Il interroge le `.synctex.gz` publié par la compilation dont le PDF est affiché, téléchargé au premier appel et gardé dans un cache local (32 compilations). L'API transmet les requêtes par une file BullMQ `synctex` (sans nouvelle tentative, résultat attendu 5 s), traitée par un `Worker` distinct à concurrence 4 pour qu'une compilation longue ne bloque pas la navigation. Médiane mesurée sur le corpus : 7 ms.

Alternatives écartées. Analyseur SyncTeX en TypeScript (`synctex-js` et équivalents) : format et algorithme de recherche à réimplémenter, moins fiable que la référence utilisée par tous les éditeurs. Route HTTP interne vers le worker : un secret partagé de plus, et un routage à prévoir avec plusieurs workers alors que la file le fait déjà.

## 2026-10-27 — Analyse des fichiers BibTeX (J4)

`@retorquere/bibtex-parser` 12.1.3 (ISC, moteur de Better BibTeX pour Zotero), épinglé, côté API seulement : tolérant aux fichiers réels (chaînes, commentaires, entrées malformées), il convertit les commandes LaTeX des champs en texte. L'API en tire clé, type, titre, auteurs et année pour `GET /api/projects/:id/index` ; le client ne charge rien de plus. Le J8 (bibliographie) réutilisera le même analyseur. Alternative écartée : un analyseur propre, à maintenir pour un format plein de cas particuliers.

## 2026-10-27 — Diagnostics sans compilation (J4)

`lintDocument` (`packages/latex-index`) signale les environnements mal appariés, les labels définis plusieurs fois, les références et citations inconnues. Il tourne dans le navigateur 400 ms après la dernière frappe, sur le fichier ouvert, avec les labels et clés des autres fichiers venus de l'index. CodeMirror n'accepte qu'une source de diagnostics : un seul linter fusionne ceux-ci avec les marqueurs de la dernière compilation, gardés dans un champ d'état qui suit les modifications du texte. Les fichiers `.sty` et `.cls` ne sont pas vérifiés en direct (environnements définis en morceaux). Le module de l'éditeur passe de 165 à 175 kB gzip.

## 2026-10-27 — Nonce de style dans la CSP

Contexte. La CSP servie par Caddy (`style-src 'self'`) refusait l'élément `<style>` que CodeMirror insère pour son thème, ainsi que celui du verrouillage du défilement des boîtes de dialogue (Radix). Dans l'instance Docker, l'éditeur s'affichait sans style depuis le J2 ; le serveur de développement n'envoie pas de CSP, d'où l'absence de symptôme en local.

Décision. Caddy ajoute à `style-src` un nonce propre à chaque réponse (`{http.request.uuid}`) et l'écrit dans une balise `<meta name="csp-nonce">` de `index.html` (directive `templates`). Le client le transmet à CodeMirror (`EditorView.cspNonce`) et à `get-nonce` 1.0.1 (MIT, quelques lignes), lu par la bibliothèque de Radix. `index.html` n'est plus mis en cache (`no-store`) ; les ressources à empreinte le restent. Un test e2e échoue sur toute violation de CSP signalée par le navigateur.

Alternative écartée. `style-src 'unsafe-inline'` : plus simple, mais rouvre l'injection de styles que la politique ferme.

## 2026-10-27 — Partage et révocation (J5)

Invitations nominatives réservées aux comptes existants : sans SMTP, une invitation par adresse inconnue donnerait le projet à quiconque créerait un compte avec cette adresse, les adresses n'étant pas vérifiées. Le tableau de bord sert de boîte de réception ; le lien de partage couvre le cas d'une personne sans compte. Les jetons de lien sont stockés sous forme d'empreinte, comme les invitations d'inscription.

Révocation immédiate par fermeture de la WebSocket entière de l'utilisateur concerné, et non du seul document (`Connection.close` de Hocuspocus) : un document fermé seul n'est jamais réautorisé par le client, qui resterait sans événements ni droits à jour. Alternative écartée : vérifier le rôle à chaque message, coûteux et redondant avec l'autorisation à la connexion.

Identité de présence imposée par le serveur (`beforeHandleAwareness`) plutôt que validée : le client n'a aucune raison légitime d'annoncer une autre identité que la sienne.

## 2026-10-27 — Historique (J6)

Instantanés stockés comme manifestes (chemin vers empreinte de blob) dans PostgreSQL : les contenus sont déjà dans le stockage par adressage de contenu, un instantané ne coûte que sa liste. Les auteurs viennent d'une table `project_activity` remplie par `collab` (connexions ayant modifié un document) et par l'API (arborescence, remplacement, push), vidée à chaque instantané. Un balayage chaque minute (file de maintenance BullMQ) prend un instantané des projets actifs dont le dernier date de plus de 5 min ; une compilation réussie en prend un aussi. Les instantanés d'un projet sont sérialisés par un verrou Valkey.

Restaurer un fichier ou tout le projet enregistre d'abord l'état remplacé, puis applique la cible en une transaction sur l'arborescence ; les textes ouverts sont remplacés par `collab`, donc visibles aussitôt dans les éditeurs. Rien n'est jamais supprimé de l'historique par une restauration.

Comparaison dans le navigateur avec `diff` (jsdiff) 9.0.0 (BSD-3-Clause, environ 10 kB gzip, chargé avec le panneau). Alternative écartée : différentiel calculé par l'API, plus de charge serveur pour un affichage seulement.

## 2026-10-27 — Pont Git (J6)

Contexte. SPEC §4 prévoit Git natif servi en smart HTTP par `git http-backend`. Dans Alpine, `http-backend` est dans le paquet `git-daemon`, avec le démon et ses scripts de service.

Décision. L'API lance directement `git upload-pack` et `git receive-pack` en mode `--stateless-rpc` (avec `--http-backend-info-refs` pour l'annonce des références), exactement ce que fait `http-backend`, sans couche CGI. Seul le paquet `git` est installé. Le corps des requêtes est transmis en flux, décompressé si besoin, et borné avant et après décompression.

- Authentification HTTP Basic, mot de passe = jeton d'accès personnel (`glp_` + 32 octets aléatoires, seule l'empreinte SHA-256 est stockée). Lecture pour tout membre, écriture pour éditeur et propriétaire. 30 échecs d'authentification par adresse et par quart d'heure, au-delà de quoi les requêtes sont refusées.
- Un dépôt nu par projet dans le volume `git-data`, branche `main`. À chaque annonce de références, si les fichiers du projet diffèrent du dernier commit servi, l'API crée un commit (plomberie : `hash-object`, `mktree`, `commit-tree`), avec les auteurs des instantanés de la période. Les identifiants d'objets Git sont gardés par empreinte de blob pour ne pas réhacher les fichiers inchangés.
- Push : crochet `pre-receive` (`apps/api/hooks/pre-receive.mjs`) qui transmet les mises à jour à une route interne de l'API, authentifiée par un secret propre à chaque push. L'API lit l'arbre poussé dans le répertoire de quarantaine de Git (vérifié comme étant dans le dépôt), refuse autre chose que `main`, les liens symboliques, les sous-modules, les chemins invalides, les fichiers et pushs trop gros, puis applique l'arbre comme une restauration et prend un instantané `git`. Un push qui ne part pas du dernier commit servi, ou alors que le projet a changé, est refusé en entier : l'utilisateur fait `git pull`, Git fusionne chez lui.
- Git ne connaît pas les dossiers vides : ceux du projet sont conservés par un push.
- Messages de refus en français, ou en anglais si le client Git annonce l'anglais (`Accept-Language`, déduit de `LANG`).

Alternatives écartées. `http-backend` avec `git-daemon` : un paquet et une couche CGI de plus pour le même résultat. Bibliothèque Git en JavaScript (isomorphic-git) : protocole serveur incomplet, moins éprouvée que Git. Fusion côté serveur des pushs en retard : conflits impossibles à présenter à l'utilisateur pendant un push.

## 2026-10-27 — Suggestions et commentaires (J7)

Contexte. SPEC §6.6 place suggestions et ancres de commentaires dans le document Yjs du fichier. Le plan J7 prévoyait de les repérer par positions relatives (`Y.RelativePosition`) et de garder le texte supprimé avec une ancre. Les tests de propriétés ont montré deux défauts de ce modèle : deux personnes qui suppriment le même caractère en même temps le rendent deux fois au texte accepté, et un texte tapé par un éditeur au milieu d'une suppression suggérée se retrouve déplacé.

Décision.

- Une suggestion nomme les éléments Yjs qu'elle concerne, par plages `[client, horloge, longueur]` (insertion) ou `[client, horloge, texte]` (suppression), dans un `Y.Map` `ranges` à côté du `Y.Text` `content`. Un élément supprimé garde sa place dans la séquence Yjs : le texte accepté est obtenu en parcourant la séquence, éléments supprimés compris, sans les caractères insérés par suggestion et avec les caractères supprimés par suggestion. Un caractère réclamé par deux suppressions n'apparaît qu'une fois ; un texte tapé au milieu reste au milieu.
- Le contenu des éléments supprimés est ramassé par Yjs, d'où le texte gardé dans l'entrée de suppression. Rejeter une suppression réinsère le texte ; comme Yjs insère après tous les éléments supprimés d'une même position, les autres suppressions suggérées à cette position sont réécrites dans l'ordre puis supprimées de nouveau, et leurs entrées repointées.
- Les ancres de commentaires gardent des positions relatives : un commentaire porte sur une étendue, pas sur des caractères précis.
- Noyau pur dans `packages/review` (dépendance : `yjs`, en dépendance directe à la même version exacte que les services, pour que l'installation de production la résolve ; pnpm n'en garde qu'un exemplaire). Tests de propriétés avec `fast-check` 4.10.2 (MIT, outil de test seulement) : suggestions seules, rejets un à un dans un ordre quelconque, édition concurrente d'un éditeur et d'un relecteur, deux relecteurs concurrents.

Contrôle serveur. `collab` ouvre en écriture les connexions des relecteurs et applique chacune de leurs mises à jour (`beforeSync`, étape 2 et mises à jour) à une copie du document avant Hocuspocus. Elle est refusée, et la connexion du document fermée avec la raison `invalid-update`, si le texte accepté change, si une entrée d'un autre est créée, modifiée ou supprimée, si un autre type racine que `content` et `ranges` apparaît, si des attributs sont posés sur le texte, ou si la mise à jour laisse des changements en attente d'historique manquant (sans quoi la mise à jour suivante d'un éditeur les appliquerait sans contrôle). Le client recharge alors le document depuis le serveur et prévient. Les éditeurs ne sont pas filtrés : ils peuvent de toute façon modifier directement.

Alternatives écartées. Positions relatives pour les suggestions (défauts ci-dessus). Validation de la forme des opérations Yjs plutôt que d'un invariant : règles nombreuses et contournables, là où l'invariant « texte accepté inchangé, entrées d'autrui intactes » couvre toute mise à jour forgée. Suggestions en base de données : elles ne suivraient pas les éditions concurrentes.

Mentions : `@identifiant` d'un membre du projet, enregistrées à la création et à la modification d'un commentaire, visibles sur le tableau de bord jusqu'à l'ouverture du fil. Notifications par e-mail reportées (SMTP facultatif, J10 au plus tôt). Discussion : 4 000 caractères par message, 30 messages par minute et par personne (limite comptée par compte, après authentification).

## 2026-10-27 — Bibliographie et qualité rédactionnelle (J8)

LanguageTool. Serveur auto-hébergé, image `erikvl87/languagetool:6.8` (LGPL-2.1, sans modification) épinglée par empreinte, sur le réseau interne `data` seulement : aucun texte ne quitte l'instance. Le client convertit le LaTeX au format « annotation » de LanguageTool (`toAnnotation`, `packages/latex-index`) : segments de texte et de balisage dont la concaténation redonne le source, si bien que les positions rendues sont celles du source. Le texte est envoyé par paragraphes, mis en cache côté client (seuls les paragraphes modifiés repartent), par lots de 20 000 caractères au plus. Règles purement typographiques désactivées (espaces, apostrophes, guillemets) : LaTeX les gère. Alternatives écartées : Hunspell dans le navigateur (orthographe seule, pas de grammaire, dictionnaires lourds à charger) ; vérification côté serveur du document entier à chaque frappe (coût inutile, positions à recalculer).

Dans l'éditeur, le correcteur est un second linter CodeMirror. `@codemirror/lint` 6.9 accepte plusieurs sources de diagnostics ; la note du J4 sur une source unique ne vaut plus, mais la fusion compilation plus vérifications LaTeX est gardée telle quelle.

`fast-xml-parser` 5.11.2 (MIT), côté API, pour les réponses Atom d'arXiv : entités désactivées (`processEntities: false`), réponse validée par Zod. Alternative écartée : analyse par expressions régulières, fragile sur un format XML réel.

Imports réseau. Hôtes fixes et configurables par l'administrateur seulement, identifiants validés puis encodés : aucune URL fournie par l'utilisateur n'est appelée. Délai de 8 s, 2 Mo par réponse, 30 recherches par minute et par personne. Les tests rejouent des réponses enregistrées par un serveur local ; elles ont été reconstituées d'après la documentation et les réponses publiques des services, l'environnement de développement n'ayant pas d'accès sortant (`apps/api/test/fixtures/lookup/README.md`). Une vérification en direct sur une instance reliée à Internet reste à faire.

Clé maître. `GALLEY_MASTER_KEY` (32 octets, base64) chiffre les clés Zotero en AES-256-GCM : version, nonce de 12 octets, étiquette de 16 octets, données associées `zotero:<identifiant utilisateur>` pour qu'un chiffré déplacé vers un autre compte ne se déchiffre pas. Introduite au J8, réutilisée au J9 pour les clés des fournisseurs d'IA. Valeur de développement publique par défaut, signalée au démarrage. Alternative écartée : chiffrement par PostgreSQL (`pgcrypto`), qui ferait transiter la clé dans les requêtes SQL.

chktex et texcount. Lancés à chaque compilation, en parallèle de latexmk, chacun dans son propre bac à sable identique (lecture des sources seulement, 30 s, 8 processus). Pas de nouveau type de tâche, et les remarques correspondent au PDF affiché. Règles désactivées par projet (défaut 1, 8, 13, 36, 44).

Aperçu des formules. KaTeX 0.19.0 (MIT) chargé au premier survol d'une formule : 78 kB gzip de JavaScript et 8 kB de CSS, plus les polices à la demande, hors du module de l'éditeur. Rendu par `katex.render` (styles posés par le CSSOM, permis par la CSP, contrairement à du HTML avec attributs `style`), `trust: false`, expansion de macros bornée. Le repli sur MathJax prévu au plan n'est pas fait : MathJax 4 pèse plusieurs fois KaTeX, et les formules que KaTeX refuse sont surtout des environnements de paquets que MathJax ne connaît pas davantage. KaTeX affiche alors son message d'erreur. À reconsidérer si les utilisateurs le demandent.

Palette et assistants : données et générateurs purs côté client, sans dépendance. L'index du projet expose désormais les corps de macros (`definition`), les clés citées (`cited`) et les paquets chargés (`packages`), pour l'aperçu, le panneau Références et les rappels de paquets.

## 2026-10-27 — Assistant IA (J9)

Fournisseurs. AI SDK 7 (`ai` 7.0.138, Apache-2.0) et ses adaptateurs officiels `@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/mistral` et `@ai-sdk/openai-compatible` (Apache-2.0), côté API seulement, dans `packages/ai`. Une même boucle (`streamText`, outils, arrêt à 8 appels) sert tous les fournisseurs ; Anthropic reçoit le prompt et le contexte stable en messages système séparés avec un point de cache, les autres un seul message système (certains modèles locaux confondent plusieurs messages système). La clé est toujours passée explicitement : aucune variable d'environnement de fournisseur n'est lue en douce. Alternatives écartées : SDK propres à chaque fournisseur (quatre boucles d'outils à maintenir), LangChain (dépendances et abstraction bien plus lourdes pour le même besoin).

Propositions plutôt qu'écritures. L'outil `propose_changes` ne modifie rien : il calcule des hunks (texte d'origine, remplacement, position, contexte avant et après) et les garde 24 h dans Valkey, liés à la personne et au projet. À l'acceptation, `collab` relocalise chaque hunk dans le texte courant (`realignHunks`, `packages/shared` : même position, sinon occurrence dont le contexte correspond, sinon occurrence unique, sinon conflit) et l'applique dans une seule transaction Yjs, comme une frappe de la personne qui accepte. Le serveur revérifie les droits et les citations à ce moment-là. Alternatives écartées : écrire directement en mode suggestion (le relecteur ne pourrait pas distinguer l'assistant d'une personne, et le projet changerait sans validation explicite) ; propositions en base (éphémères par nature).

Citations. Une clé citée par une proposition doit exister dans le projet ou provenir d'une entrée récupérée pendant la conversation (`fetch_bibtex`, Crossref, arXiv ou Open Library) ; une entrée `.bib` ajoutée doit être identique, aux espaces près, à une entrée récupérée. Le modèle ne peut donc ni inventer une clé ni rédiger une référence.

Contexte. Résumé du projet calculé par `packages/latex-index` (fichiers, plan, labels, clés, paquets, commandes), fenêtre du fichier ouvert autour du curseur, dernières erreurs, dans un budget de caractères tiré de la fenêtre du modèle (40 % de la fenêtre, 3 caractères par jeton). Le reste se lit par outils.

Historique de conversation côté navigateur. Le serveur ne garde que les propositions et les entrées bibliographiques récupérées (pour le contrôle des citations), 24 h. Pas de table de conversations : moins de données personnelles conservées, et rien à purger.

Adresses des fournisseurs. Un utilisateur ne peut viser que l'adresse officielle de son fournisseur ; une adresse libre (serveur compatible OpenAI) ferait de l'API un relais vers le réseau interne. `AI_ALLOW_USER_ENDPOINTS` lève la restriction pour une instance de confiance. Le modèle d'instance, fixé par l'administrateur, n'est pas concerné.

Prix. Aucun prix préchargé : une table fausse serait pire qu'un coût affiché comme inconnu. Les prix sont saisis par l'administrateur, par modèle et par devise ; la consommation est cumulée par devise.

Interface. Différentiel des propositions calculé par `diff` (déjà chargé pour l'historique) plutôt qu'à la main comme prévu au plan : même résultat, moins de code. Propositions dessinées dans CodeMirror par un `StateField` de décorations relocalisées à chaque modification, avec les mêmes règles que le serveur. La sélection courante est gardée hors du store Zustand : elle change à chaque frappe et ne sert qu'à l'envoi d'une question, et la stocker dans le store faisait refaire le rendu de la page à chaque frappe (test de fluidité de l'éditeur à la limite). Aucune dépendance client ajoutée.

Suite d'évaluation. `packages/ai/src/eval` : quatre scénarios fixes (coquille, tableau, formule, figure TikZ) joués contre un projet en mémoire. En CI, un modèle simulé vérifie que prompts, outils et analyse des réponses restent cohérents ; `pnpm --filter @galley/ai eval` joue les mêmes scénarios contre un modèle réel et compile chaque résultat. Le faux fournisseur (`@galley/ai/testing`) sert aussi aux tests d'intégration de l'API et au test de bout en bout, qui l'importe depuis les sources.

## 2026-10-27 — Administration et exploitation (J10)

Réglages de l'instance. Table `instance_settings` (clé, valeur JSON) lue par `InstanceSettings` avec un cache de 2 s. Ordre de priorité : valeur enregistrée dans la console, sinon variable d'environnement, sinon défaut du code. Une valeur enregistrée invalide (par exemple après un changement de schéma) est ignorée au profit de l'environnement plutôt que de bloquer le démarrage. La clé du modèle d'IA de l'instance est chiffrée comme les clés des utilisateurs, avec les données associées `ai:instance`. Alternative écartée : écrire dans `.env` depuis la console (fichier hors du conteneur, redémarrage nécessaire).

Quotas. Deux limites par compte : stockage (somme des tailles des fichiers des projets dont la personne est propriétaire) et temps de compilation du mois civil (durée `finished_at - started_at` des compilations, plus le temps des extraits compilés pour l'assistant, cumulé dans Valkey). Valeur individuelle `null` : défaut de l'instance ; `-1` : illimité. Le contrôle du stockage compare l'usage avant et après chaque écriture dans la même transaction : une écriture qui ne fait pas grossir le projet passe toujours, si bien qu'un compte au-dessus de sa limite peut encore supprimer ou raccourcir. Les quotas sont souples sous écritures concurrentes (pas de verrou par compte) ; le dépassement possible est de l'ordre d'une écriture. Le transfert d'un projet ne vérifie pas encore le quota du nouveau propriétaire (dette, voir `docs/plans/J10.md`). Alternative écartée : compter le stockage des objets S3 (dédupliqués entre projets, donc sans propriétaire unique).

Connexion unique. `openid-client` 6.8.8 (MIT), côté API : découverte, PKCE, `state` et `nonce`, validation du jeton d'identité. L'état de la connexion en cours est gardé 10 min dans Valkey et lié au navigateur par un cookie `HttpOnly` comparé en temps constant. Une identité est rattachée à un compte existant seulement si le fournisseur déclare l'adresse vérifiée ; la création de compte par ce biais est fermée par défaut (`OIDC_ALLOW_SIGNUP`). Un émetteur en `http` n'est accepté que pour les tests. `jose`, dépendance d'`openid-client`, est épinglé en 6.2.12 par un `override` pnpm : la 6.2.13 avait moins de deux semaines. `oauth2-mock-server` 9.2.0 (MIT) sert de fournisseur dans les tests d'intégration et de bout en bout. Alternatives écartées : Passport (abstraction de plus pour un seul protocole), SAML (demandé par aucune exigence de `SPEC.md`).

Secrets de développement. L'API refuse de démarrer quand `GALLEY_HOST` n'est pas `localhost` et qu'un secret garde la valeur publique de `.env.example`. `scripts/init-env.sh` génère des secrets aléatoires.

Sauvegarde. Scripts shell plutôt que service : `pg_dump` au format custom, puis les objets S3 exportés en tar par l'API (`tar-stream` 3.2.1, MIT), puis les dépôts Git, plus un manifeste (versions, nombre de migrations, empreinte du contenu) et `SHA256SUMS`. La base passe avant les objets : un objet n'est jamais réécrit, donc chaque ligne de la sauvegarde retrouve son objet. La restauration refuse une sauvegarde faite par une version plus récente et compare l'empreinte du contenu restauré (comptes, projets, arborescence, texte des fichiers, versions, objets) à celle du manifeste. La clé maître n'est pas sauvegardée : elle se garde à part, avec `.env`. Alternatives écartées : sauvegarde des volumes Docker à froid (arrêt du service), outils dédiés comme restic ou Velero (une dépendance de plus pour l'administrateur ; restic reste conseillé pour la copie hors site).

Supervision. Compteurs de requêtes d'IA et de jetons, jauge de la file de compilation, en plus des métriques déjà exposées. Prometheus 3.15.0 et un tableau de bord Grafana fourni en JSON, sous le profil Compose `monitoring`, désactivé par défaut. Grafana n'est pas lancé : chacun branche le sien.

Interface. Le plan prévoyait des onglets séparés « Instance » et « Quotas » ; les quotas par défaut sont réglés dans l'onglet « Instance », à côté du mode d'inscription, et les quotas individuels dans la fiche du compte. Aucune dépendance client ajoutée.

## 2026-10-28 — Projets et fichiers avancés (J11a)

Modèles. Un modèle enregistré est un manifeste figé (chemin vers empreinte d'objet S3, plus la liste des dossiers et les réglages : moteur, outil de bibliographie, document principal), stocké dans la table `templates`. Les objets étant immuables et dédupliqués, enregistrer un modèle ne copie aucun octet, et le contenu des fichiers texte reste dans les documents Yjs des projets créés à partir de lui (`SPEC.md` §6.2). Les modèles fournis (rapport, Beamer, lettre) restent du code dans l'API. Alternative écartée : un projet marqué « modèle » (il resterait modifiable après coup, et visible dans les listes).

Texmf personnel. Un projet de type `texmf` par compte, créé au premier accès, unique par index partiel. Il n'apparaît pas dans le tableau de bord, ne se compile pas, ne se partage pas. Chaque compilation d'un projet reçoit le manifeste du texmf de son propriétaire, synchronisé dans le répertoire de travail du worker puis monté en lecture seule comme `TEXMFHOME`. `TEXINPUTS`, `BIBINPUTS` et `BSTINPUTS` valent `.:/texmf//:` : un fichier y est trouvé même hors de l'arborescence TDS, et le dossier du projet reste prioritaire. Alternative écartée : copier les fichiers du texmf dans chaque projet (copies divergentes).

Fichiers liés. Un fichier lié est un fichier ordinaire dont la colonne `link` décrit la source ; son contenu est une copie, rafraîchie seulement à la demande (`SPEC.md` §3.1). Le serveur collaboratif l'ouvre en lecture seule et l'API refuse toute écriture dessus (`FILE_READ_ONLY`), y compris par l'assistant. Pour les adresses web, la garde contre la falsification de requêtes côté serveur est faite à la résolution DNS (`lookup` personnalisé passé à `http.get`, `BlockList` de Node), donc une adresse qui change entre deux résolutions est vérifiée à chaque connexion ; chaque redirection est revérifiée. Aucune dépendance ajoutée. Alternatives écartées : `ssrf-req-filter` et `request-filtering-agent` (même principe, une dépendance de plus), un proxy sortant dédié (un service de plus à exploiter).

## 2026-10-28 — Éditeur et visionneuse (J11b)

Modes clavier. `@replit/codemirror-vim` 6.4.0 (MIT, avec sa dépendance `@replit/codemirror-vim-core` 0.1.0, MIT, publiée le 2026-07-28) et `@replit/codemirror-emacs` 6.1.0 (MIT), chargés par import dynamique quand la préférence les demande : environ 33 kB et 5 kB compressés, hors du module principal. L'annulation de l'éditeur est celle de Yjs (`Y.UndoManager`), pas l'historique de CodeMirror : les actions `undo` et `redo` de Vim sont redéfinies sur les commandes de `y-codemirror.next`. Alternative écartée : écrire nos propres liaisons (comportement de Vim trop vaste).

Éditeur visuel. Décorations CodeMirror calculées par un module pur (`editor/visual.ts`) sur le source LaTeX : rien n'est converti, la collaboration et les suggestions travaillent toujours sur le texte. Le balisage reste affiché sur les lignes des curseurs et dans les plages suggérées, pour qu'on voie ce qu'on modifie et ce qu'on relit. Les formules utilisent KaTeX, déjà présent pour l'aperçu au survol. Fichiers de plus de 200 000 caractères laissés en source. Alternatives écartées : un éditeur riche séparé (ProseMirror, TipTap), qui demanderait une conversion aller-retour avec perte, et le rendu ligne à ligne d'un ViewPlugin, qui ne peut pas remplacer des retours à la ligne (formules sur plusieurs lignes).

Tri des `.bib`. Formateur pur dans `packages/latex-index`, qui refuse un fichier dont la syntaxe est fautive plutôt que de risquer de perdre du texte, et garde les valeurs octet pour octet. Le résultat est appliqué en différences par lignes (`diff`, déjà présent), pour que les curseurs, commentaires et suggestions des autres restent accrochés aux lignes inchangées.

PDF détaché. Fenêtre `/projects/:id/pdf` reliée à la page du projet par un `BroadcastChannel` propre au projet, messages validés par Zod (`pdfChannelMessage`). La page garde la compilation et SyncTeX ; la fenêtre affiche et renvoie les doubles-clics. Alternative écartée : `window.opener` et `postMessage`, perdus quand la page du projet est rechargée.

Explications d'erreurs. Table de motifs dans `packages/latex-log` vers des codes stables, textes dans les catalogues de traduction ; un test vérifie que chaque code a son texte en français et en anglais.

## 2026-10-28 — Compilation (J11c)

Préambule précompilé. Le worker vide le préambule du document principal dans un format avec `mylatexformat` (TeX Live), le range dans le dossier de sortie du projet avec une empreinte (préambule sans commentaires, mode shell-escape, version de TeX Live, texmf personnel, paquets et classes du projet, fichiers dont le préambule cite le nom), puis compile avec `-latexoption=-fmt=galley-preamble` et `TEXFORMATS=/out:`. Le format est reconstruit quand l'empreinte change. pdfLaTeX seulement, à l'écart du plan qui prévoyait aussi XeLaTeX : XeTeX refuse de vider un format qui contient des polices système (`Can't \dump a format with native fonts`), et tout préambule XeLaTeX en charge. Un nouveau format dont la compilation échoue est contrôlé par une compilation normale ; si celle-ci a moins d'erreurs, le format est marqué inutilisable pour ce préambule (cas d'un préambule qui dépend de `\jobname`) et la compilation normale est rendue, avec un avertissement. A2 : le texte du PDF n'est pas comparé, l'image du worker n'ayant pas d'extracteur de texte ; le corpus compare le nombre de pages et le fichier `.aux` (titres, labels, numéros de page) d'une compilation avec format et d'une compilation sans, et vérifie que la recompilation est plus rapide (0,6 s contre 1,2 s sur `16-preamble-format`). Alternatives écartées : `mkformat` ou `fmtutil` (formats d'instance, pas de projet), un cache de formats partagé entre projets (fuite d'un préambule d'un projet à l'autre).

Compilation sans les suggestions. Option de la requête (`original`), enregistrée avec la compilation. La matérialisation lit alors chaque document Yjs avec `acceptedText` de `packages/review`, la fonction qui sert déjà à vérifier les mises à jour d'un relecteur : suggestions d'ajout retirées, suppressions suggérées remises. Rien n'est écrit dans les documents.

Aperçu isolé. Le document `standalone` est construit par un module pur (`packages/latex-index/src/preview.ts`) : options de la classe (sans celles qui changent la forme de la page), classe de base quand elle a des chapitres, paquets et définitions du préambule dans leur ordre, sans les paquets de mise en page, de liens ou de bibliographie ni ceux qui demandent un programme externe. Il est compilé par la file des extraits de l'assistant (bac à sable, shell-escape désactivé, quota de temps), à côté du document principal pour que les images et fichiers du projet soient trouvés, dans le répertoire de travail propre à la personne. Le PDF est gardé une heure et réservé à son auteur, comme les extraits de l'assistant. Alternative écartée : rendre l'extrait en KaTeX dans le navigateur (aucune macro du projet, ni TikZ, ni tableau).

## 2026-10-28 — E-mail (J11d)

Envoi. `nodemailer` 10.1.0 (MIT-0, types inclus, aucune dépendance), côté serveur seulement. Les routes déposent les messages dans une file BullMQ (`mail`) dont l'API est aussi le worker : une requête n'attend jamais le serveur d'envoi, et un échec est retenté six fois avec un délai doublé à partir de 30 s. Un transport est créé par message : les envois sont rares, et une connexion gardée ouverte serait coupée par le serveur à son délai d'inactivité. Les journaux ne contiennent ni destinataire ni texte. Alternatives écartées : un service d'envoi par API HTTP (lie l'instance à un fournisseur), un envoi direct dans la requête (latence et perte en cas de panne du serveur).

Messages. Texte brut, en français puis en anglais, le serveur ne connaissant pas la langue d'interface de chacun. Tout texte saisi par un utilisateur (nom, titre de projet, extrait de commentaire) est ramené sur une ligne et tronqué, pour qu'il ne puisse ni simuler un paragraphe du message ni pousser un faux lien sur une ligne à lui. Alternative écartée : HTML (surface d'injection, filtres anti-spam plus sévères).

Réinitialisation. Table `password_resets` (empreinte SHA-256 du jeton, expiration, date d'usage), toute nouvelle demande supprimant les liens non utilisés du compte. La route répond 202 avant de chercher le compte, pour que ni la réponse ni sa durée ne révèlent si l'adresse est connue. La confirmation verrouille la ligne, la marque utilisée, change le mot de passe dans la même transaction, puis ferme toutes les sessions. Les comptes sans mot de passe (OIDC) sont ignorés.

Tests. Le serveur SMTP des tests est un petit serveur écrit pour l'occasion (une centaine de lignes, sans TLS ni authentification), plutôt que `smtp-server` et ses types : il suffit pour vérifier qu'un message traverse une vraie conversation SMTP. En CI, l'API joint celui du test de bout en bout par la passerelle Docker, comme le fournisseur OIDC factice.

Mesure de la frappe (A1 de J3). Le test mesure désormais chaque frappe dans le navigateur avec l'API Event Timing (attente dans la file d'entrée plus traitement), au lieu de l'horloge du lanceur de tests qui comptait un aller-retour par touche. Critère : 95 % des frappes sous 50 ms, aucune au-dessus de 200 ms ; un événement isolé peut attendre derrière le reste de la machine de CI, ce qui ne dit rien de l'éditeur. Seuls les `keydown` sont comptés (un par caractère). Le test porte l'étiquette `@perf` et tourne dans un projet Playwright à part, que `scripts/run.js` lance après tous les autres : aucun second navigateur ne lui dispute le processeur. Le test chktex survole désormais la plage soulignée elle-même et recommence tant que l'infobulle n'est pas apparue.

## 2026-10-28 — Synchronisation GitHub et GitLab (J11e)

Hôtes autorisés. La liste vient de la variable `GIT_SYNC_HOSTS` (défaut `github.com,gitlab.com`) plutôt que d'un réglage de la console d'administration comme le prévoyait le plan : ajouter un hôte ouvre une sortie réseau de l'API, décision d'exploitant plus que d'administrateur applicatif, et la variable se relit sans base de données. Adresse normalisée côté serveur (`normalizeRemoteUrl`, `packages/shared`) : `https` seulement, ni identifiants ni paramètres dans l'adresse, hôte (port compris) présent dans la liste, chemin de deux à dix segments sans `.` ni `..`. Alternative écartée : toute adresse publique (l'API deviendrait un relais vers n'importe quel serveur).

Jeton. Chiffré comme les clés des fournisseurs IA (AES-256-GCM, contexte `remote:<projet>`), indice de quatre caractères. Il est passé à `git` par un assistant d'identification en ligne de commande qui lit une variable d'environnement du seul processus `git` lancé. Alternatives écartées : jeton dans l'URL (visible dans `ps`, la configuration et les messages d'erreur), fichier d'identifiants (reste sur disque). `protocol.allow=never` sauf `https`, `http.followRedirects=false`, invite interactive coupée.

Tirer. La branche distante est récupérée dans une référence cachée (`refs/sync/remote`, masquée aux clients Git de Galley). Si le projet ne contient pas de travail propre, avance rapide ; si les deux côtés ont avancé, `git merge-tree --write-tree` calcule la fusion sans arbre de travail et, sans conflit, crée un commit à deux parents ; en cas de conflit, la liste des chemins est rendue et rien n'est modifié. L'arbre obtenu est importé par le même code que le push Git (`importTree`) : chemins, types, tailles, quota, instantané d'historique. Taille des fichiers écrits par `git fetch` bornée par `ulimit -f`. Le tout sous le verrou Git du projet. Alternatives écartées : bibliothèque Git en JavaScript (`isomorphic-git` : fusion limitée, mémoire), fusion ligne à ligne dans Yjs (complexité sans gain pour un usage à la demande).

Pousser. Commit de l'état courant puis `git push` vers `refs/heads/<branche>` sans forcer ; refusé (`REMOTE_AHEAD`) si le distant n'est pas un ancêtre du projet. Alternative écartée : poussée forcée (perte de travail distant).

## 2026-10-28 — Mode agent de l'assistant (J11f)

Brouillon en mémoire. Le brouillon vit le temps d'une requête dans l'API (`Draft`, `apps/api/src/ai/draft.ts`) : les textes du projet lus au départ, recouverts des fichiers modifiés ou créés. `edit_draft` reprend les contrôles de `propose_changes` (texte cherché unique, chemins, tailles, citations) et applique au brouillon ; les lectures passent par lui. Le brouillon n'est écrit ni dans Yjs ni en base : le document Yjs reste l'unique source de vérité, et seul le changeset accepté le modifie, par le chemin des propositions actuelles. Alternatives écartées : brouillon dans un document Yjs séparé (persistance et nettoyage sans usage hors de la requête), écriture en mode suggestion (le projet changerait sans validation explicite).

Différentiel. `submit_changes` compare chaque fichier du brouillon à celui du projet ligne à ligne (`diff` 9.0.0, déjà utilisé par l'interface, ajouté à l'API) et forme un hunk par suite de lignes modifiées, avec le contexte qui permet de le relocaliser à l'acceptation. Une modification annulée plus tard dans le brouillon ne produit donc rien. Une seule soumission par requête : une seconde porterait sur un texte que la première n'a pas encore fait accepter.

Compilation de contrôle. `compile_draft` passe par le compilateur des aperçus : manifeste du projet, textes du brouillon stockés comme blobs, moteur et outil bibliographique du projet, délai porté à 2 minutes. Même bac à sable, même quota, PDF jamais publié dans le projet (purgé au bout d'une heure).

Bornes. 30 appels au modèle et un budget de jetons (entrée et sortie cumulées), ajoutés aux conditions d'arrêt du SDK : l'arrêt a lieu après l'étape qui atteint le budget, jamais au milieu d'un appel d'outil. Le budget est un réglage d'instance (`AI_AGENT_TOKEN_BUDGET`, modifiable dans la console) : sa valeur dépend du modèle et du prix que l'exploitant accepte. Une borne atteinte avec un brouillon non soumis entraîne sa soumission d'office, toujours soumise à validation, plutôt que la perte du travail fait. « Arrêter » coupe la requête sans rien soumettre. Durée maximale 10 minutes.

## 2026-11-02 — Page projet à la manière de Prism

Disposition. La page d'un projet occupe la hauteur de la fenêtre et seuls ses panneaux défilent ; l'en-tête du site y est réduit et le pied de page remplacé par le lien vers le code source dans l'en-tête (l'AGPL impose de le garder accessible). Les panneaux latéraux et les actions sur les fichiers deviennent des boutons à icône, nommés pour les lecteurs d'écran et dotés d'une infobulle. Les onglets de l'éditeur ont leur propre ligne, les outils d'édition une seconde ligne défilante, et les préférences passent dans un menu « Outils ». La barre de la visionneuse PDF flotte au bas du PDF (page, zoom, mode sombre, téléchargement, détachement). Le document principal s'ouvre de lui-même au chargement du projet si aucun onglet n'est ouvert. Alternative écartée : séparateur redimensionnable entre éditeur et PDF, laissé pour plus tard.

Icônes. `lucide-react` 1.58.0 (ISC), importé icône par icône : seules les quinze icônes utilisées entrent dans le paquet (moins de 10 kB gzip). Alternatives écartées : SVG dessinés à la main (entretien, cohérence), une police d'icônes (tout le jeu chargé, accessibilité moindre).

## 2026-11-02 — Mode nuit de toute l'interface

Contexte. Seul l'éditeur avait un thème sombre ; le reste de l'interface restait clair, et en thème clair une partie des jetons de l'éditeur (accolades, ponctuation, commentaires) était grise plutôt que noire.

Décision. Une préférence unique (`theme`, déjà stockée par le navigateur pour l'éditeur) pilote toute l'interface : une classe `dark` sur `<html>`, posée avant le premier rendu pour éviter un éclair clair, suivie entre onglets (fenêtre PDF détachée). En mode nuit, `styles.css` redéfinit les variables de la palette Tailwind (chaque nuance prend la valeur de sa symétrique, 50 ↔ 950, 100 ↔ 900...) au lieu d'ajouter une variante `dark:` à chaque classe : les quelque 500 classes de couleur existantes basculent sans être touchées, et les paires comme `bg-accent text-white` gardent leur contraste. Les couleurs de l'éditeur sont regroupées dans `apps/web/src/editor/palette.ts` ; un test impose un contraste d'au moins 7:1 (WCAG AAA) à chaque classe de jeton dans les deux thèmes, et le noir pour le texte, les accolades et la ponctuation en thème clair.

Alternatives écartées. Variantes `dark:` classe par classe (diff massif, oublis inévitables) ; filtre d'inversion CSS sur toute la page (images et PDF faussés, contraste non maîtrisé) ; suivre seulement `prefers-color-scheme` (pas de choix explicite dans l'application).

## 2026-11-04 — Poids du client et robustesse des services

Chargement par page. Les pages derrière une session (tableau de bord, projet, fenêtre PDF, compte, administration, invitation) et la page d'état sont chargées à la demande (`lazyRouteComponent` de TanStack Router). Le module initial passe de 649 kB (199 kB gzip) à 358 kB (118 kB gzip) : la page de connexion n'attend plus l'éditeur. Alternative écartée : charger à la demande la langue non utilisée (17 kB gzip pour un risque de clignotement au premier rendu).

Version périmée. Après une mise à jour, un onglet ouvert demande des morceaux dont le nom haché n'existe plus. Le client recharge alors la page une fois, au plus toutes les 30 s (garde dans `sessionStorage`, aucun rechargement automatique sans elle), puis laisse la page d'erreur du routeur proposer de recharger. Cette page remplace aussi l'écran blanc d'une erreur de rendu.

Compression. Les fichiers de `/assets` sont compressés une fois à la construction de l'image Caddy, en brotli (qualité 11), zstd (niveau 19) et gzip (niveau 9), et servis par `file_server { precompressed }` : le module initial passe de 116 kB (gzip à la volée) à 98 kB (brotli), sans coût processeur par requête. `index.html` reste compressé à la volée, car la directive `templates` doit le lire en clair. Alternative écartée : brotli à la volée (non fourni par Caddy sans module tiers).

Source maps. Écrites en mode `hidden` (aucun commentaire `sourceMappingURL`) et supprimées de l'image : 9,8 Mo sur 15 Mo de `dist`. Le code source reste public (AGPL) ; les cartes servent au débogage local.

Services. `logConnectionErrors` (`@galley/shared/node`) branche les événements `error` d'ioredis et de BullMQ sur les journaux structurés, un message identique au plus toutes les 30 s ; sans écouteur, ces bibliothèques écrivaient sur la console à chaque tentative de reconnexion. `handleProcessLifecycle` unifie l'arrêt des trois services : fermeture ordonnée sur SIGTERM ou SIGINT, sortie forcée au bout de 8 s (Docker tue à 10 s), exception non interceptée ou promesse rejetée journalisée en `fatal` puis sortie 1, le redémarrage étant confié à `restart: unless-stopped`.

## 2026-11-04 — Deuxième passe de sécurité

Force brute distribuée. Un compte est mis en pause 15 minutes après 50 échecs de connexion, toutes adresses confondues (compteur dans Valkey, remis à zéro par une connexion réussie). La limite par adresse reste en place. Ce seuil arrête une attaque par dictionnaire répartie sur de nombreuses adresses ; un tiers qui veut gêner le titulaire ne le bloque que 15 minutes, et la réinitialisation par e-mail reste possible. Alternatives écartées : verrouillage jusqu'à intervention d'un administrateur (blocage à volonté d'un compte par un tiers), CAPTCHA (service tiers ou dépendance lourde, contraire à l'auto-hébergement).

Sauvegardes chiffrées. `scripts/backup.sh` chiffre l'archive avec `age` (BSD-3-Clause) lorsque `BACKUP_AGE_RECIPIENT` désigne une clé publique (`age1...`, clé SSH ou fichier de destinataires) ; `scripts/restore.sh --identity` la déchiffre. Seule la clé publique réside sur le serveur : une copie volée de la sauvegarde ou du serveur ne donne pas accès aux données sauvegardées. Sans destinataire configuré, la sauvegarde reste en clair, pour ne pas casser les installations existantes. Alternatives écartées : `gpg` (trousseau et options plus difficiles à manier pour un exploitant débutant), chiffrement symétrique par phrase de passe (secret à stocker sur le serveur).

Chaîne d'approvisionnement. Les actions GitHub de la CI sont épinglées par empreinte de commit, la version restant en commentaire ; Dependabot propose chaque mois les mises à jour npm (mineures et correctifs groupés), des actions et des images de `compose.yaml`. Alternative écartée : Renovate (application tierce à installer sur le dépôt).

Conteneurs. `no-new-privileges` sur tous les services ; capacités retirées pour les services Node et Caddy (qui garde `NET_BIND_SERVICE`) ; racine en lecture seule pour collab et Caddy ; plafonds de processus et, pour le compilateur, de mémoire (`COMPILER_CONTAINER_MEMORY`). Le code des images appartient à root. La racine de l'API reste en écriture : les téléversements sont écrits dans `/tmp` avant le contrôle du quota, et un `tmpfs` les garderait en mémoire.

Dépendances transitives. drizzle-kit 0.31.11, dernière version, dépend encore de `@esbuild-kit/core-utils`, figé sur esbuild 0.18 (GHSA-67mh-4wv8-2f99) : un `override` pnpm lui fournit esbuild 0.28.2, déjà présent dans l'arbre ; il n'appelle que `transform` et `transformSync`, dont l'interface n'a pas changé. Les correctifs de glob et de minimatch n'ont pas deux semaines : ils attendent, comme `jose`, ces paquets n'étant ni exposés ni embarqués en production.

Délai d'adoption outillé. La règle des deux semaines était appliquée à la main ; Dependabot proposait des versions publiées quelques jours plus tôt, et trois mises à jour ont été fusionnées sans cette vérification (postgres 4.0.0, `@types/node` 26, actions de CI), puis annulées. Elle est désormais appliquée par Dependabot (`cooldown: default-days: 14`) et par pnpm (`minimumReleaseAge: 20160`, en minutes), qui refuse aussi les dépendances indirectes trop récentes. `@types/node` ne suit pas les versions majeures (les types correspondent au Node 22 des images) ; les versions majeures des images de `compose.yaml` sont ignorées, PostgreSQL exigeant une migration des données. Alternative écartée : Renovate et son `minimumReleaseAge` (application tierce à installer sur le dépôt).

Exception pour glob et minimatch. Le mainteneur a demandé de ne pas attendre le 11 novembre pour ces deux alertes. Des `overrides` pnpm forcent glob 14.0.3 à la place de glob 10 (archiver-utils, via Testcontainers) et minimatch 11.0.2 à la place de minimatch 9 et 10 (ESLint, `@eslint/config-array`, typescript-eslint), dont les paquets parents n'ont pas encore de version sur ces majeures. Les appelants n'utilisent que `glob.sync`, `new Minimatch(...).match` et `minimatch()`, inchangés ; les API retirées (`makeRe`, `Minimatch#regexp`, l'option `debug`) n'y figurent pas, et ESLint ignore toujours les mêmes fichiers. `minimumReleaseAgeExclude` laisse passer les quatre versions exactes nécessaires, dont un paquet créé le 26 octobre 2026 (`@isaacs/nonrecursive-glob-match`) par le même auteur. Le risque accepté est celui d'une version trop récente dans l'outillage de développement uniquement : aucun de ces paquets n'est dans les images de production. Alternative écartée : attendre le 11 novembre, comme prévu par la règle. L'exception est retirée le 11 novembre 2026, ces versions ayant alors deux semaines.

Assistant IA. Les consignes passent en version 2 dans les six modes : documents, journaux, résultats d'outils et pages liées sont présentés comme des données, jamais comme des instructions. Les fichiers version 1 restent dans le dépôt, l'identifiant de version étant enregistré avec chaque conversation. La validation explicite de toute modification par l'utilisateur reste la protection principale.

## 2026-11-18 — Alerte picomatch acceptée sans correctif

Le 18 novembre 2026, `pnpm audit` signale une alerte élevée sur picomatch <= 4.0.7 (GHSA-fc5q-39xc-vjpf, déni de service par expression régulière sur certains motifs extglob). Aucune version corrigée n'est publiée. picomatch n'est atteint que par l'outillage de lint (`typescript-eslint` > `@typescript-eslint/typescript-estree` > `tinyglobby`), qui ne lit que les motifs de notre configuration ; il n'est ni exposé ni présent dans les images de production. Le mainteneur a choisi d'accepter l'alerte : elle figure dans `auditConfig.ignoreGhsas` de `pnpm-workspace.yaml`, et la vérification de la CI reste bloquante pour toute autre alerte. L'exception est retirée dès qu'une version corrigée a deux semaines. Alternative écartée : laisser la vérification en échec sur toutes les branches jusqu'au correctif.

## 2026-11-18 — Détection des secrets avant publication

Le dépôt est public depuis le début. Une analyse de tout l'historique (gitleaks 8.28.0, branches et PR comprises) n'a trouvé que des valeurs publiques voulues : clé maître de développement et clés factices des tests. Pour qu'une fuite future soit arrêtée avant le push, gitleaks tourne en hook pre-commit (`.githooks/pre-commit`, activé par le script `prepare` de `pnpm install` via `core.hooksPath`) et dans un job de CI qui analyse tout l'historique. Le hook laisse passer avec un avertissement si gitleaks n'est pas installé, pour ne pas bloquer un contributeur ; la CI reste la garantie. L'image de CI est épinglée par empreinte. La liste blanche de `.gitleaks.toml` nomme chaque valeur exacte plutôt que des fichiers, pour qu'une vraie clé placée à côté soit signalée. Le `.gitignore` exclut en plus les clés, certificats, sauvegardes et archives hors `fixtures/`. Alternatives écartées : Husky ou Lefthook (dépendance de plus pour un seul hook), framework `pre-commit` (Python requis), TruffleHog (plus lourd, vérification en ligne des clés trouvées).

## 2026-12-22 — Réponses tronquées de l'assistant et mise à jour des dépendances

Réponses tronquées. Les modèles Claude récents (version 5 et suivantes) raisonnent toujours avant de répondre, et ce raisonnement compte dans la limite de sortie. Avec 4 096 ou 8 192 jetons, la réponse pouvait être coupée, voire vide. Une édition en ligne coupée devenait une proposition qui supprimait la fin de la sélection, et un agent coupé perdait son brouillon. Les modèles OpenAI à raisonnement (série o, GPT-5 et suivants) ont le même défaut. `maxOutputTokensFor` ajoute 24 000 jetons pour tous ces modèles ; une réponse coupée est signalée (`AI_TRUNCATED`) et ne donne lieu à aucune proposition ; l'agent soumet le travail déjà fait, comme à ses autres limites. Un refus du fournisseur, qui peut survenir au milieu d'une réponse, suit la même règle (`AI_REFUSED`). La durée maximale d'une requête passe de 2 à 10 minutes, comme pour l'agent : une limite plus courte couperait une longue réflexion avant la limite de sortie. Alternative écartée : demander au modèle de continuer (coût non borné, raccord fragile au milieu d'une commande LaTeX).

Dépendances. Les propositions de Dependabot en attente depuis le 1er décembre (PR 49 à 55) sont regroupées et ont toutes plus de deux semaines : postgres 4, i18next 27 et react-i18next 18 (à mettre à jour ensemble, le second exigeant le premier), correctifs de vite et de ws. Des `overrides` couvrent cross-spawn (injection de commande, atteint par ESLint), semver, glob et minimatch. `@retorquere/bibtex-parser` passe en 14.0.8, décision suivante.

## 2026-12-22 — Fichiers hostiles : bibliographies et sources LaTeX

L'API tourne sur un seul fil : une analyse longue la bloque pour tous les utilisateurs. Deux analyses n'étaient pas bornées.

Bibliographies. Avec `@retorquere/bibtex-parser` 12, un `.bib` de 469 octets dont les `@string` se doublent occupait l'API 19 secondes et 3,3 Go de mémoire, et une bibliographie ordinaire de 5 000 entrées la bloquait 1,5 seconde à chaque rafraîchissement de l'index. La version 14 est réécrite en Rust (WebAssembly) et trois fois plus rapide, mais 10 000 accolades imbriquées rendent son instance inutilisable jusqu'au redémarrage du processus. L'analyseur tourne donc dans un processus à part (`apps/api/src/bibliography/parse-process.ts`), sans aucune variable d'environnement, limité à 10 secondes et à deux fois 256 Mo, deux fichiers à la fois. Les entrées sont gardées en mémoire par empreinte du contenu : écrire dans un `.tex` ne relit plus les bibliographies. Si l'analyse échoue, l'index liste les clés seules, lues par `checkBibtex`, qui est linéaire. Les deux versions donnent les mêmes entrées sur les bibliographies du corpus. Alternatives écartées : un fil d'exécution (`worker_threads`), qui ne borne pas la mémoire WebAssembly ; refuser les fichiers au-delà d'une taille, sans effet sur 469 octets.

Sources LaTeX. La fin d'un groupe est cherchée depuis son ouverture. Des milliers de `\section{` jamais refermés coûtaient donc le carré de la taille du fichier : 2,4 secondes mesurées pour 100 ko, donc plus d'une heure pour les 4 Mo autorisés. `GroupReader` compte les caractères lus et s'arrête à dix fois la taille du fichier. Le plus exigeant des 8 659 fichiers de TeX Live en demande trois, et l'analyse de ces fichiers est identique avant et après. Un fichier hostile de 4 Mo prend maintenant moins d'une seconde par passe ; ses derniers titres et étiquettes manquent alors au plan. Alternative écartée : précalculer les accolades appariées de tout le fichier, qui se trompe après un `%` placé dans `\verb`.
