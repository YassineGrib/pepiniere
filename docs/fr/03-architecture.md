---
title: Architecture technique
lang: fr
---

# Architecture technique

## Technologies retenues

| Couche | Choix |
|---|---|
| Framework | TanStack Start (mode SSR avec Server Functions via `createServerFn`) et TanStack Router (routage par fichiers) |
| Interface | React 19, TypeScript, Tailwind CSS v4, composants shadcn/ui (Base UI) dans le paquet `@workspace/ui`, TanStack Table, Recharts, Motion, lucide-react |
| Formulaires et validation | TanStack Form + zod |
| Base de données | PostgreSQL + Drizzle ORM (migrations via drizzle-kit) |
| Authentification et multi-locataire | Better Auth avec le plugin organisations (organisation = pépinière), membres, rôles, invitations, double authentification |
| Tests | Vitest (règles métier et serveur), Playwright (scénarios de bout en bout) |
| Build | Vite, Turborepo, npm workspaces |

L’interface est construite sur le modèle **Nexora** (mêmes composants, même expérience utilisateur).

## Structure du dépôt

```
pepiniere/
├─ apps/web/
│  ├─ src/routes/
│  │  ├─ index.tsx …          site public (accueil et tarifs)
│  │  ├─ auth.*               écrans d’authentification
│  │  ├─ onboarding.*         questionnaire de démarrage d’une nouvelle pépinière
│  │  ├─ _app.*               application de la pépinière
│  │  └─ _platform.*          console du propriétaire : locataires, offres, éditeur de questionnaire
│  ├─ src/components/<module>/  composants par module (header/toolbar/table/columns/sheet/dialog)
│  └─ src/server/<module>.ts    fonctions serveur (fines)
├─ packages/ui/               composants du modèle
├─ packages/db/               schéma Drizzle, politiques RLS, migrations, données initiales
├─ packages/domain/           règles métier pures (sans entrées/sorties)
├─ packages/i18n/             ar.json et fr.json, clés de traduction typées
└─ docs/                      documentation (ar/ et fr/)
```

## Multi-locataire et sécurité

- **Locataire = organisation Better Auth = pépinière.** Un utilisateur peut appartenir à plusieurs pépinières et passer de l’une à l’autre via le sélecteur de la barre latérale.
- Chaque table métier porte un `tenant_id`.
- **Double protection :**
  1. Le middleware serveur `tenantFn` détermine la session, la pépinière active et les permissions du membre, et rejette toute requête incomplète.
  2. Chaque requête s’exécute dans une transaction qui commence par `SET LOCAL app.tenant_id = …`, et les politiques **Row-Level Security** de PostgreSQL limitent les lignes à la pépinière courante. L’application se connecte avec un rôle qui n’est pas propriétaire des tables : RLS ne peut pas être contourné.
- Les permissions sont vérifiées côté serveur à chaque lecture ou écriture ; masquer un bouton ne suffit pas.
- Le propriétaire de la plateforme (super-admin) est un indicateur distinct sur l’utilisateur ; il accède aux routes `_platform.*`.
- Le journal d’audit conserve chaque validation, modification, annulation et correction : utilisateur, date, entité, valeur avant/après.

## Parcours d’une requête

```mermaid
sequenceDiagram
  participant UI as Interface (formulaire/loader)
  participant SF as Server Function
  participant D as packages/domain
  participant DB as PostgreSQL
  UI->>SF: données + clé d’idempotence
  SF->>SF: validation zod
  SF->>SF: tenantFn : session + pépinière + permission
  SF->>DB: BEGIN + SET LOCAL app.tenant_id
  SF->>D: application des règles métier
  D-->>SF: mouvements de stock, saisies de salaires, instantanés de coût
  SF->>DB: écriture des mouvements + audit
  SF->>DB: COMMIT
  SF-->>UI: résultat typé ou erreur typée
```

- Toute opération liée (sortie de stock + coût + salaires + audit) s’exécute dans **une seule transaction**.
- Une **clé d’idempotence** unique sur les mouvements et validations, avec verrouillage des lignes de solde (`SELECT … FOR UPDATE`) : une requête renvoyée ou des requêtes simultanées ne déduisent jamais deux fois la même quantité.

## Langues et sens d’écriture

- Le paquet `packages/i18n` contient des clés typées et deux dictionnaires : `ar` (par défaut) et `fr`.
- La langue est mémorisée par utilisateur ; la langue par défaut de la pépinière vient de la politique `locale.default_language`.
- La route racine définit `<html lang dir>` selon la langue.
- Un passage unique sur le modèle convertit les classes physiques en classes logiques : `ml/mr → ms/me`, `left/right → start/end`, `text-left → text-start`, et inverse les icônes directionnelles.
- Nombres, dates et devises sont formatés via `Intl` en `ar-DZ` ou `fr-DZ`.
- Une police arabe (ex. IBM Plex Sans Arabic) est ajoutée à côté de Geist.
- Les noms visibles par les clients (essences) ont un champ arabe et un champ français.

## Gestion des erreurs

- Les fonctions serveur renvoient des erreurs typées : `ValidationError`, `PermissionDenied`, `Conflict`, `NotFound` ; l’interface les affiche en erreurs de champ ou en notifications.
- Les violations des règles métier portent une clé de traduction et des paramètres, jamais un texte brut.
- En cas d’erreur, la transaction est entièrement annulée ; aucune opération n’apparaît partiellement enregistrée.

## Exigences techniques générales

- Les quantités sont stockées en unités de base : masse en grammes, volume en millilitres, comptage en pièces (`numeric(14,3)`).
- Les montants sont stockés en centimes (`bigint`) de dinar algérien.
- Dates et heures selon le fuseau horaire de la pépinière (`Africa/Algiers`).
- Sauvegardes planifiées et test de restauration régulier.
- L’interface ne décide ni des permissions ni du coût final ; le serveur fait foi.

## Sauvegarde et restauration

La stratégie de sauvegarde et de reprise après sinistre garantit la durabilité et l'intégrité de l'ensemble des données multi-locataires :

- **Sauvegardes quotidiennes automatiques :** exécution nocturne de `pg_dump --format=custom` produisant une archive compressée et cohérente de la base de données.
- **Politique de rétention :** rotation des archives selon le schéma grand-père-père-fils (GFS) : 7 sauvegardes journalières quotidiennes, 4 sauvegardes hebdomadaires, et 12 sauvegardes mensuelles archivées.
- **Sauvegarde déportée chiffrée :** réplication immédiate des archives vers un stockage hors-site distant et chiffré au repos (clé gérée hors de l'infrastructure de base de données).
- **Procédure de restauration :**
  1. Préparation de l'instance cible : récréation préalable des rôles PostgreSQL (`app_user` et rôle de connexion applicative) via `pg_dumpall --roles-only` avant toute injection de données.
  2. Restauration de la base : commande `pg_restore --exit-on-error --dbname=<cible>` assurant l'interruption immédiate en cas de discordance de schéma ou d'erreur de contrainte.
  3. Conservation des propriétaires d'objets et des privilèges de sécurité RLS.
- **Exercice mensuel de simulation de sinistre :** audit périodique de conformité exécutant le script `node scripts/backup-check.mjs --source <url> --target <url_db_vierge>`. Le script vérifie d'abord que le rôle connecté est superutilisateur ou `BYPASSRLS` (et que la source contient au moins un locataire), sinon il échoue avec « a superuser URL is required » : sous RLS, les requêtes ne verraient aucune ligne. Il compare ensuite ligne par ligne le résultat des requêtes déterministes de réconciliation `reconcile.sql` : nombre de lignes par table, soldes de matières et de plants par cellule face à la somme de leurs mouvements (et aux réservations), totaux bruts des colonnes monétaires par locataire (valeur des mouvements de stock, main-d’œuvre approuvée, dépenses, lignes de répartition des frais généraux, factures émises, encaissements clients, avoirs de retour, coût des lignes livrées), quantités des lignes de commande, tables soumises à RLS forcée et déclencheurs. Il ne recalcule ni les coûts de lots ni les créances clients. Les mots de passe des URL ne sont jamais affichés.
- **Environnement de développement PGlite :** pour sauvegarder l'état local en développement, arrêter le serveur web et copier le répertoire `.data/` ; ou utiliser l'API mémoire `dumpDataDir` / `loadDataDir` pour la sauvegarde et restauration programmatique.

## Exports et documents d’impression

- **Export Excel (.xlsx) :**
  - Traitement intégralement exécuté dans le navigateur avec la bibliothèque `write-excel-file`, chargée dynamiquement par `import()` au moment du clic pour ne pas alourdir le bundle principal.
  - Typage strict des cellules : montants en centimes convertis en dinars divisés par 100 avec le format `#,##0.00`, taux en points de base divisés par 10 000 avec le format de pourcentage `0.00%`, quantités entières avec séparateur de milliers `#,##0`, dates au format `dd/mm/yyyy`, en-têtes en gras.
  - Prise en charge RTL : orientation de la feuille de droite à gauche (`rightToLeft="1"`) lorsque la langue active est l'arabe.
  - Confidentialité : aucune donnée masquée à l'écran (absence de permission) n'est exportée.
- **Documents d’impression (PDF) :**
  - Impression directe via le moteur de rendu du navigateur (`window.print()`) exploitant les règles CSS `@page { size: A4; margin: 10mm }` et évitant les sauts de page inopportuns (`break-inside: avoid`).
  - Composant de gabarit partagé `PrintLayout` respectant l'alignement RTL en arabe et LTR en français.
  - Documents pris en charge : bons de livraison, factures de vente, devis (commandes en brouillon), étiquettes de lot (grille 2 × 4) et fiches de coût analytique de lot. Aucun moteur serveur de rendu PDF n'est requis.
