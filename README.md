# Omnibiz — serveur Node.js et MySQL

Cette branche retire Supabase du chemin d’exécution de l’application. Le navigateur utilise un client REST interne (`src/lib/api-client.ts`), l’API est portée par Express/Node.js, et MySQL 8.4 stocke les comptes, profils, espaces, rôles, catalogues et données métier. Les anciennes migrations SQL Supabase restent dans `supabase/migrations/` comme références historiques; elles ne sont plus exécutées par l’application.

## Démarrage rapide avec Docker Compose

Prérequis : Docker Engine et le plugin Docker Compose. À la racine du dépôt :

```bash
cp .env.example .env
```

Modifiez au minimum `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD` et `JWT_SECRET`. Pour que le tout premier compte devienne Super Admin en configuration de production, définissez également `BOOTSTRAP_ADMIN_EMAIL` à l’adresse exacte utilisée pour l’inscription. Le secret JWT doit être généré aléatoirement (par exemple `openssl rand -base64 48`) et ne doit jamais être commité.

```bash
docker compose up --build
```

L’application (frontend et API) sera accessible sur `http://localhost:3001`; le healthcheck est `http://localhost:3001/api/health`. Le volume Docker `omnibiz_mysql_data` conserve les données MySQL. Les migrations SQL et les catalogues sont appliqués automatiquement au démarrage du serveur. Pour arrêter les conteneurs sans supprimer les données : `docker compose down`. **Ne lancez pas `docker compose down -v` si vous voulez conserver la base.**

Compose active la récupération de la clé RSA MySQL uniquement entre les deux conteneurs de son réseau privé; le port MySQL côté hôte reste lié à `127.0.0.1`. Pour une base MySQL externe ou un autre réseau, configurez `MYSQL_SSL=true` avec une chaîne de confiance système ou fournissez `MYSQL_SSL_CA_FILE`/`MYSQL_SSL_CA_BASE64`. Ne mettez pas `MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=true` sur un réseau non maîtrisé. En production, placez l’application derrière HTTPS et sauvegardez le volume MySQL.

## Développement sans Docker

Installez MySQL 8.4, créez la base `omnibiz` et un compte ayant les privilèges sur cette base. Copiez `.env.example` vers `.env`, ajustez les paramètres `MYSQL_*`, mettez `NODE_ENV=development`, puis :

```bash
npm ci
npm run db:migrate
```

Lancez ensuite, dans deux terminaux :

```bash
npm run server:dev
npm run dev
```

Vite relaie `/api` vers `http://127.0.0.1:3001`. Sans `BOOTSTRAP_ADMIN_EMAIL`, le premier compte créé en développement devient Super Admin, à condition qu’aucun Super Admin n’existe déjà. Pour un MySQL local sans TLS utilisant `caching_sha2_password`, activez `MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL=true` uniquement si la connexion reste sur une machine/réseau de confiance; préférez TLS pour les connexions distantes.

## Migration des données existantes depuis Supabase

Le schéma MySQL est prêt, mais aucun transfert de données distant n’a été exécuté dans cette branche : les identifiants et l’accès à la base Supabase source n’étaient pas disponibles. L’import ponctuel est fourni dans `server/scripts/import-supabase.js` et nécessite les variables `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` dans `.env`. La clé service-role est un secret serveur : ne la mettez jamais dans `VITE_*`, le code navigateur ou Git.

La procédure valide d’abord le snapshot (références et appartenances aux espaces), puis remplace les lignes applicatives de la base MySQL cible dans une transaction unique. En cas d’échec, l’effacement et les insertions sont annulés ensemble; une sauvegarde reste recommandée, car un import réussi remplace bien les données existantes. Vérifiez soigneusement `MYSQL_HOST`/`MYSQL_DATABASE` et n’exécutez cette opération que sur la base de destination voulue :

```bash
npm ci
npm run supabase:import -- --wipe-target
```

L’importeur lit les tables par pages, recrée `auth_users` avec des mots de passe aléatoires inconnus, et conserve les IDs/profils/membres. Supabase ne fournit pas les mots de passe en clair ni les empreintes réutilisables via son API admin : les comptes importés ne pourront donc pas se connecter avant qu’un nouveau mot de passe leur soit attribué. Après l’import, vous pouvez définir un mot de passe localement avec saisie masquée :

```bash
npm run admin:set-password -- administrateur@exemple.com
```

Répétez la commande pour les autres comptes à réactiver. Les utilisateurs sans e-mail dans leur ancien profil reçoivent une adresse technique `@legacy.invalid` et devront être corrigés par l’administrateur. Vérifiez les volumes par table et les relations métier avant de basculer les utilisateurs.

L’importeur demande explicitement `--wipe-target` pour éviter un effacement accidentel. Il ne migre pas les mots de passe, les jetons de session, les objets de stockage Supabase ni les journaux d’authentification internes non représentés par les tables applicatives.

## Architecture et sécurité

- Authentification e-mail/mot de passe par `bcryptjs`; jetons JWT Bearer valables 8 heures.
- Le premier Super Admin en développement est choisi par bootstrap atomique. En `NODE_ENV=production`, renseignez `BOOTSTRAP_ADMIN_EMAIL`; le premier compte correspondant à cette adresse peut effectuer le bootstrap. Si un import a conservé un Super Admin, le bootstrap n’en crée pas un second.
- Le serveur applique les règles d’accès par utilisateur, propriétaire, espace et permissions de rôle sur les opérations CRUD. Les tables et colonnes sont en liste blanche et les valeurs SQL paramétrées. Les mutations sont limitées aux IDs relus et verrouillés sous autorisation; les déplacements inter-tenant sont interdits, et les relations métier sont contrôlées côté API et par des clés étrangères composées dans MySQL.
- `tenant-users` remplace la fonction Edge Supabase pour ajouter/retirer les membres et réinitialiser leur mot de passe; la gestion des mots de passe admin ne passe pas par l’API CRUD générique.
- Les inscriptions émettent immédiatement un compte local : aucun service d’e-mail/confirmation ou de récupération autonome n’est configuré. Ajoutez un fournisseur e-mail et un parcours de récupération avant d’ouvrir une instance publique.
- Le jeton d’accès est stocké côté navigateur; activez HTTPS et une politique CSP stricte en production et envisagez une session `HttpOnly` si le modèle de menace l’exige.
- Les secrets locaux restent dans `.env`, ignoré par Git. Vérifiez `npm audit` et mettez les dépendances à jour avant une mise en production.

## Vérifications

```bash
npm run typecheck
npm run build
npm run lint
```

`npm run db:migrate` est idempotent au niveau des migrations numérotées. `npm run start` démarre l’API et sert `dist/` si le frontend a été compilé; en environnement production, utilisez plutôt l’image Docker fournie.

## Caisse (POS) et ticket de caisse

Le module **Caisse** est disponible dans les 7 domaines (migration `003_pos.sql`, qui l'ajoute aussi aux espaces existants). Il s'adapte au domaine d'après les modules actifs de l'espace :

| Modules actifs | Catalogue de la caisse | Écritures |
| --- | --- | --- |
| `products` (commerce, restaurant) | Produits (prix lus en base) | Commande + lignes (si `orders`), facture payée, paiement, **stock décrémenté** si `inventory` est actif |
| `services` (beauté/fitness, services) | Services | Facture payée, paiement |
| aucun des deux (éducation, crèche, préparation aux examens) | Lignes libres (frais, inscriptions…) | Facture payée si `invoices`, sinon paiement seul |

La vente est enregistrée par `POST /api/pos/checkout` dans **une seule transaction MySQL** : prix et stock sont recalculés côté serveur (le client n'envoie jamais de prix pour un produit ou un service), les ventes d'un espace sont sérialisées (numérotation sans trou, stock fiable) et un `client_ref` rend l'appel idempotent. Les droits sont ceux du module Commandes (`orders.*`) ou `pos.*`. Chaque vente garde un instantané (`pos_sales`, lecture seule via l'API générique) : les réimpressions sont fidèles.

Le propriétaire règle son ticket dans **Ticket de caisse** (en-tête, pied de page, devise, TVA incluse, papier 58/80 mm, police, champs affichés) avec aperçu et ticket de test. Les réglages sont stockés dans `tenants.settings.receipt` et **revalidés côté serveur**. Le même modèle sert à l'impression des factures.

Tests : `npm test` exécute les tests unitaires ; avec `TEST_MYSQL=1` et une base MySQL vide accessible via les variables `MYSQL_*`, `server/tests/pos.integration.test.js` démarre le vrai serveur et vérifie ventes, stock, isolation entre espaces et droits (la CI fournit un MySQL 8.4).

Notes : les montants des ventes sont en TTC ; il n'y a pas encore d'annulation/remboursement ni de remise ; les libellés de la caisse sont en français.
