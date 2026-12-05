# PrestaPointage

Appli de pointage **hors ligne** pour Android (web app installable). Elle reprend les boutons du bot
PrestaBot (Conduite, Travail, Repos, Attente, Bateau / train, Fin de journée) et le calcul de `/salaire`,
mais tout reste sur le téléphone : aucune connexion n'est nécessaire une fois l'appli installée.

L'appli n'envoie **rien** au bot. Tu reportes toi-même les journées dans Discord quand tu en as besoin,
puis tu coches « Reportée dans le bot » dans le détail de la journée pour t'y retrouver.

## Ce qu'il y a dedans

| Onglet | Rôle |
|---|---|
| 🚛 Journée | Commencer la journée (maintenant ou à une heure passée), changer d'activité, arrêter, fin de journée (avec nuitée, sans nuitée, repos hebdo réduit). |
| 📅 Historique | Les journées du mois, leurs totaux, le détail des créneaux. Ajouter ou supprimer un créneau oublié, marquer un jour férié, rouvrir une journée, ajouter une journée oubliée. |
| 💶 Salaire | La même estimation que `/salaire` (régime belge puis luxembourgeois au 30/11/2026), calculée avec les journées de l'appli uniquement. |
| ⚙️ Réglages | Le régime (Belgique ou Luxembourg), le taux horaire et la valeur de la nuitée, à partir d'une date. Sauvegarde des journées dans un fichier et restauration. Liste des journées pas encore reportées dans le bot. |

Les règles sont celles du bot : la date d'une journée est la date de son début à l'heure de Bruxelles,
et les heures de nuit (22 h – 6 h) sont comptées à l'heure de Bruxelles. Les heures affichées sont celles
du téléphone (donc l'heure anglaise quand tu es en Angleterre).

## Mettre l'appli en ligne (une seule fois, gratuit)

Pour qu'Android accepte de l'installer et qu'elle marche sans réseau, la page doit être servie une fois en
HTTPS. Le plus simple est GitHub Pages :

1. Crée un compte gratuit sur https://github.com (si tu n'en as pas).
2. En haut à droite : **+** → **New repository**. Nom : `prestapointage`, coche **Public**, puis **Create repository**.
3. Clique sur **uploading an existing file**, puis glisse **tout le contenu** du dossier `PrestaPointage`
   (y compris le dossier `icones`). Clique sur **Commit changes**.
4. Va dans **Settings** → **Pages**. Sous *Branch*, choisis `main` et `/ (root)`, puis **Save**.
5. Après une minute, l'adresse s'affiche : `https://TON-PSEUDO.github.io/prestapointage/`.

Le code est public mais ne contient aucune donnée : tes journées ne quittent jamais ton téléphone.

## Installer sur le téléphone

1. Ouvre l'adresse ci-dessus dans **Chrome** sur Android (avec du réseau, une seule fois).
2. Menu **⋮** → **Installer l'application** (ou **Ajouter à l'écran d'accueil**).
3. Vérifie : passe en mode avion et ouvre l'appli depuis son icône. Elle doit s'ouvrir normalement.

⚠️ Les journées sont stockées dans l'appli sur le téléphone. Si tu la désinstalles ou si tu effaces les
données de Chrome, elles sont perdues : fais **💾 Enregistrer un fichier** de temps en temps.

## Mettre à jour l'appli plus tard

1. Modifie les fichiers, puis dans `sw.js` change la ligne `const VERSION = "prestapointage-v1.1.0";`
   (par exemple `v1.1.1`). Sans ça, le téléphone garderait l'ancienne version.
2. Envoie les fichiers modifiés sur GitHub (même méthode qu'à l'étape 3).
3. Ouvre l'appli avec du réseau, ferme-la et rouvre-la : la nouvelle version est en place. Tes journées sont gardées.

Le taux horaire, la nuitée et le régime se changent directement dans l'appli (⚙️ Réglages), sans toucher au code.
Les autres valeurs (suppléments, retenues) sont dans `logique.js` (bloc `PAIE`) : si tu les changes dans le bot
(`Config/payroll.js`), change-les aussi là. « Remettre les valeurs du bot » reprend les taux de ce bloc.

## Tester sur le PC

- Calculs : `npm test` (vérifie aussi que les barèmes, les heures de nuit et le salaire sont identiques
  au bot, en lisant le dossier `..\PrestaBot` voisin).
- Écran : `npm start` puis ouvre http://localhost:8080 dans Chrome (touche F12 → mode téléphone).
