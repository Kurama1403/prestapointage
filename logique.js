// PrestaPointage : toute la logique sans écran (dates, totaux, salaire, sauvegarde).
// Ce fichier est chargé par la page ET par les tests Node : il ne touche ni au DOM ni au stockage.
// Les règles copient celles du bot PrestaBot pour que les chiffres soient identiques :
//   - la date de la journée et les heures de nuit (22:00–06:00) suivent l'heure de Bruxelles ;
//   - le salaire reprend Config/payroll.js, Utils/payrollCalculator.js et Commandes/salaire.js.
(function (racine, fabrique) {
    if (typeof module === "object" && module.exports) module.exports = fabrique();
    else racine.Logique = fabrique();
})(typeof self !== "undefined" ? self : this, function () {
    "use strict";

    const ZONE = "Europe/Brussels";
    const TYPES = ["driving", "work", "rest", "waiting", "ferry_train"];
    const NOMS = {
        driving: "Conduite", work: "Travail", rest: "Repos", waiting: "Attente", ferry_train: "Bateau / train"
    };
    const ICONES = { driving: "🚛", work: "🛠️", rest: "☕", waiting: "⏳", ferry_train: "🚢" };
    const FINS = ["none", "overnight", "reduced_rest"];

    // ---------------------------------------------------------------- Barèmes (copie de Config/payroll.js)
    // ⚠️ Si tu changes un taux dans le bot, change-le aussi ici (un test vérifie que les deux sont identiques).
    const PAIE = {
        rates: [
            {
                effectiveFrom: "2026-01-01", country: "BE", label: "Belgique",
                hourly: 15.449, overnight: 47.931, rgptHourly: 1.8175,
                sundaySupplementRate: 0, holidaySupplementRate: 1.00,
                nightSupplementRate: 0, overtimeSupplementRate: 0, socialProfile: "BE"
            },
            {
                effectiveFrom: "2026-11-30", country: "LU", label: "Luxembourg", taxClass: "1",
                hourly: 19.2270, overnight: 29.00,
                sundaySupplementRate: 0.70, holidaySupplementRate: 2.00,
                nightSupplementRate: 0.15, overtimeSupplementRate: 0.40,
                rgptHourly: 0, socialProfile: "LU"
            }
        ],
        estimatedTax: { minimum: 0.25, maximum: 0.30 },
        luxembourg: {
            health: 0.0305, pension: 0.085, dependency: 0.014,
            dependencyMonthlyAllowance: 692.83, employmentFundSurcharge: 0.07,
            brackets: [
                { upTo: 13230, rate: 0 }, { upTo: 15435, rate: 0.08 }, { upTo: 17640, rate: 0.09 },
                { upTo: 19845, rate: 0.10 }, { upTo: 22050, rate: 0.11 }, { upTo: 24255, rate: 0.12 },
                { upTo: 26550, rate: 0.14 }, { upTo: 28845, rate: 0.16 }, { upTo: 31140, rate: 0.18 },
                { upTo: 33435, rate: 0.20 }, { upTo: 35730, rate: 0.22 }, { upTo: 38025, rate: 0.24 },
                { upTo: 40320, rate: 0.26 }, { upTo: 42615, rate: 0.28 }, { upTo: 44910, rate: 0.30 },
                { upTo: 47205, rate: 0.32 }, { upTo: 49500, rate: 0.34 }, { upTo: 51795, rate: 0.36 },
                { upTo: 54090, rate: 0.38 }, { upTo: 117450, rate: 0.39 }, { upTo: 176160, rate: 0.40 },
                { upTo: 234870, rate: 0.41 }, { upTo: Infinity, rate: 0.42 }
            ]
        }
    };

    // ---------------------------------------------------------------- Barèmes réglables dans l'appli
    // Un réglage = { depuis: "AAAA-MM-JJ", pays: "BE" | "LU", horaire, nuitee }.
    // Les autres valeurs (suppléments dimanche/nuit/heures sup, RGPT, impôts) viennent du régime choisi.
    const MODELES = Object.fromEntries(PAIE.rates.map(r => [r.country, r]));
    const REGLAGES_DEFAUT = PAIE.rates.map(r => ({ depuis: r.effectiveFrom, pays: r.country, horaire: r.hourly, nuitee: r.overnight }));
    let baremes = PAIE.rates;

    function verifierReglage(r) {
        if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(r.depuis) || Number.isNaN(Date.parse(r.depuis))) throw new Error("Date de début invalide.");
        if (!MODELES[r.pays]) throw new Error("Régime inconnu (Belgique ou Luxembourg).");
        if (!(Number.isFinite(r.horaire) && r.horaire > 0 && r.horaire < 200)) throw new Error("Taux horaire invalide.");
        if (!(Number.isFinite(r.nuitee) && r.nuitee >= 0 && r.nuitee < 1000)) throw new Error("Valeur de nuitée invalide.");
        return { depuis: r.depuis, pays: r.pays, horaire: r.horaire, nuitee: r.nuitee };
    }

    /** Applique les réglages (liste de périodes) au calcul du salaire. Renvoie la liste triée et vérifiée. */
    function definirReglages(reglages) {
        const liste = (reglages && reglages.length ? reglages : REGLAGES_DEFAUT).map(verifierReglage)
            .sort((a, b) => a.depuis.localeCompare(b.depuis));
        baremes = liste.map(r => ({ ...MODELES[r.pays], effectiveFrom: r.depuis, hourly: r.horaire, overnight: r.nuitee }));
        return liste;
    }

    /** Ajoute (ou remplace, si même date) une période de barème. */
    function ajouterReglage(reglages, nouveau) {
        const r = verifierReglage(nouveau);
        return [...reglages.filter(x => x.depuis !== r.depuis), r].sort((a, b) => a.depuis.localeCompare(b.depuis));
    }

    // ---------------------------------------------------------------- Dates à l'heure de Bruxelles
    const formatBxl = new Intl.DateTimeFormat("en-GB", {
        timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    });

    function partiesBxl(secondes) {
        const p = {};
        for (const { type, value } of formatBxl.formatToParts(new Date(secondes * 1000))) p[type] = value;
        return { annee: Number(p.year), mois: Number(p.month), jour: Number(p.day), heure: Number(p.hour) % 24 };
    }

    /** Date de service (AAAA-MM-JJ) d'un instant, comme le bot : jour calendaire à Bruxelles. */
    function dateBxl(secondes) {
        const p = partiesBxl(secondes);
        return `${p.annee}-${String(p.mois).padStart(2, "0")}-${String(p.jour).padStart(2, "0")}`;
    }

    /** Minuit à Bruxelles pour une date AAAA-MM-JJ, en secondes. */
    function minuitBxl(dateIso) {
        const [a, m, j] = dateIso.split("-").map(Number);
        let t = Date.UTC(a, m - 1, j) / 1000 - 2 * 3600;
        // Bruxelles est à UTC+1 ou UTC+2 : on avance heure par heure jusqu'à tomber sur la bonne date.
        while (dateBxl(t) !== dateIso) t += 3600;
        return t;
    }

    function jourSemaine(dateIso) { // 1 = lundi … 7 = dimanche
        const [a, m, j] = dateIso.split("-").map(Number);
        return new Date(Date.UTC(a, m - 1, j)).getUTCDay() || 7;
    }

    /** Semaine ISO « annéeSemaine-numéro », comme luxon (weekYear-weekNumber). */
    function cleSemaine(dateIso) {
        const [a, m, j] = dateIso.split("-").map(Number);
        const d = new Date(Date.UTC(a, m - 1, j));
        d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
        const debutAnnee = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
        const numero = Math.ceil(((d - debutAnnee) / 86400000 + 1) / 7);
        return `${d.getUTCFullYear()}-${numero}`;
    }

    function decalerDate(dateIso, jours) {
        const [a, m, j] = dateIso.split("-").map(Number);
        const d = new Date(Date.UTC(a, m - 1, j + jours));
        return d.toISOString().slice(0, 10);
    }

    // ---------------------------------------------------------------- Calculs d'une journée
    /**
     * Secondes de conduite/travail entre 22:00 et 06:00 (heure de Bruxelles).
     * Bruxelles a toujours un décalage d'heures entières : on découpe chaque créneau à chaque
     * heure pleine et on regarde l'heure locale du morceau.
     */
    function secondesDeNuit(creneaux) {
        let total = 0;
        for (const c of creneaux) {
            if (c.type !== "driving" && c.type !== "work") continue;
            let t = c.start;
            while (t < c.end) {
                const finHeure = Math.min(c.end, Math.floor(t / 3600) * 3600 + 3600);
                const h = partiesBxl(t).heure;
                if (h >= 22 || h < 6) total += finHeure - t;
                t = finHeure;
            }
        }
        return total;
    }

    function selectionFin(fin) {
        if (fin === "reduced_rest") return { nuitees: 2, reposReduit: true, travailPaye: 8 * 3600 };
        if (fin === "overnight") return { nuitees: 1, reposReduit: false, travailPaye: 0 };
        return { nuitees: 0, reposReduit: false, travailPaye: 0 };
    }

    /** Créneaux terminés + activité en cours (jusqu'à « maintenant »). */
    function creneauxAvecEnCours(jour, maintenant) {
        const liste = [...(jour.activities || [])];
        if (jour.active && maintenant > jour.active.start) {
            liste.push({ type: jour.active.type, start: jour.active.start, end: maintenant });
        }
        return liste;
    }

    /** Totaux d'une journée, au même format que les lignes de getPrestaSummaryByPeriod du bot. */
    function totauxJour(jour, maintenant = Math.floor(Date.now() / 1000)) {
        const creneaux = creneauxAvecEnCours(jour, maintenant);
        const t = { driving: 0, work: 0, rest: 0, waiting: 0, ferry_train: 0 };
        for (const c of creneaux) t[c.type] += c.end - c.start;
        const fin = jour.end ? selectionFin(jour.endType) : selectionFin("none");
        return {
            service_date: jour.date,
            driving_seconds: t.driving,
            work_seconds: t.work + fin.travailPaye,
            rest_seconds: t.rest,
            waiting_seconds: t.waiting,
            ferry_train_seconds: t.ferry_train,
            overnight_count: fin.nuitees,
            overnight: fin.nuitees > 0,
            reduced_weekly_rest: fin.reposReduit,
            reduced_rest_paid_seconds: fin.travailPaye,
            holiday: Boolean(jour.holiday),
            night_seconds: secondesDeNuit(creneaux),
            amplitude: (jour.end || maintenant) - jour.start
        };
    }

    // ---------------------------------------------------------------- Modifications d'une journée
    // Toutes ces fonctions renvoient une NOUVELLE journée (rien n'est modifié sur place) ou lèvent une erreur en français.
    function nouvelleJournee(debut, typeInitial = null) {
        if (typeInitial !== null && !TYPES.includes(typeInitial)) throw new Error("Activité inconnue.");
        return {
            date: dateBxl(debut), start: debut, end: null,
            activities: [], active: typeInitial ? { type: typeInitial, start: debut } : null,
            endType: "none", holiday: false
        };
    }

    function changerActivite(jour, type, quand) {
        if (jour.end) throw new Error("Cette journée est déjà terminée.");
        if (!TYPES.includes(type)) throw new Error("Activité inconnue.");
        if (quand < jour.start) throw new Error("L'heure choisie est avant le début de la journée.");
        const suite = { ...jour, activities: [...jour.activities] };
        if (jour.active) {
            if (jour.active.type === type) throw new Error("Cette activité est déjà en cours.");
            if (quand < jour.active.start) throw new Error("L'heure doit être après le début de l'activité en cours.");
            if (quand > jour.active.start) suite.activities.push({ type: jour.active.type, start: jour.active.start, end: quand });
        } else {
            const derniere = jour.activities.at(-1);
            if (derniere && quand < derniere.end) throw new Error("L'heure choisie chevauche l'activité précédente.");
        }
        suite.active = { type, start: quand };
        return suite;
    }

    function arreterActivite(jour, quand) {
        if (!jour.active) throw new Error("Aucune activité n'est en cours.");
        if (quand < jour.active.start) throw new Error("L'heure doit être après le début de l'activité.");
        const suite = { ...jour, activities: [...jour.activities], active: null };
        if (quand > jour.active.start) suite.activities.push({ type: jour.active.type, start: jour.active.start, end: quand });
        return suite;
    }

    function terminerJournee(jour, fin, quand) {
        if (jour.end) throw new Error("Cette journée est déjà terminée.");
        if (!FINS.includes(fin)) throw new Error("Type de fin inconnu.");
        const suite = jour.active ? arreterActivite(jour, quand) : { ...jour };
        suite.end = Math.max(quand, suite.start);
        suite.endType = fin;
        return suite;
    }

    function rouvrirJournee(jour) {
        return { ...jour, end: null, endType: "none" };
    }

    /** Ajout manuel d'un créneau (oubli). Les créneaux restent triés et ne doivent pas se chevaucher. */
    function ajouterCreneau(jour, creneau) {
        const c = { type: creneau.type, start: Math.round(creneau.start), end: Math.round(creneau.end) };
        if (!TYPES.includes(c.type)) throw new Error("Activité inconnue.");
        if (!(c.end > c.start)) throw new Error("La fin doit être après le début.");
        if (c.end - c.start > 24 * 3600) throw new Error("Un créneau ne peut pas dépasser 24 h.");
        const autres = [...jour.activities];
        if (jour.active) autres.push({ start: jour.active.start, end: Infinity });
        if (autres.some(a => c.start < a.end && a.start < c.end)) throw new Error("Ce créneau chevauche une activité déjà pointée.");
        const activities = [...jour.activities, c].sort((a, b) => a.start - b.start);
        const suite = { ...jour, activities };
        suite.start = Math.min(jour.start, c.start);
        if (jour.end) suite.end = Math.max(jour.end, c.end);
        return suite;
    }

    function supprimerCreneau(jour, index) {
        const activities = jour.activities.filter((_, i) => i !== index);
        return { ...jour, activities };
    }

    // ---------------------------------------------------------------- Fichier de sauvegarde
    const FORMAT = "prestapointage-sauvegarde";
    const VERSION = 1;

    function paquetSauvegarde(jours) {
        return {
            format: FORMAT, version: VERSION, app: "PrestaPointage",
            savedAt: new Date().toISOString(),
            days: [...jours].sort((x, y) => x.date.localeCompare(y.date))
        };
    }

    /** Vérifie une journée lue dans un fichier de sauvegarde (le fichier a pu être modifié à la main). */
    function journeeValide(j) {
        const entier = v => Number.isInteger(v) && v > 0;
        return Boolean(j) && /^\d{4}-\d{2}-\d{2}$/.test(j.date) && entier(j.start)
            && (j.end === null || entier(j.end))
            && Array.isArray(j.activities)
            && j.activities.every(a => a && TYPES.includes(a.type) && entier(a.start) && entier(a.end) && a.end > a.start)
            && (j.active === null || j.active === undefined || (TYPES.includes(j.active.type) && entier(j.active.start)))
            && FINS.includes(j.endType || "none");
    }

    // ---------------------------------------------------------------- Salaire (copie de Commandes/salaire.js)
    function baremePour(dateIso) {
        const r = baremes.filter(x => x.effectiveFrom <= dateIso)
            .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))[0];
        if (!r) throw new Error("Aucun barème n'est réglé pour cette période : ajoute-en un dans Réglages.");
        return r;
    }

    function impotProgressif(montant, tranches) {
        let precedent = 0, impot = 0;
        for (const t of tranches) {
            impot += Math.max(0, Math.min(montant, t.upTo) - precedent) * t.rate;
            if (montant <= t.upTo) break;
            precedent = t.upTo;
        }
        return impot;
    }

    function netLuxembourg(imposable, indemnites = 0, exoneresSociaux = 0) {
        const s = PAIE.luxembourg;
        const brutSocial = imposable + exoneresSociaux;
        const health = brutSocial * s.health;
        const pension = brutSocial * s.pension;
        const dependency = Math.max(0, brutSocial - s.dependencyMonthlyAllowance) * s.dependency;
        const socialContributions = health + pension + dependency;
        const annuel = Math.max(0, (imposable - health - pension) * 12);
        const incomeTax = impotProgressif(annuel, s.brackets) * (1 + s.employmentFundSurcharge) / 12;
        return {
            health, pension, dependency, socialContributions, incomeTax,
            net: Math.max(0, imposable + exoneresSociaux - socialContributions - incomeTax) + indemnites
        };
    }

    function netBelgique(imposable, indemnites = 0) {
        return {
            minimum: imposable * (1 - PAIE.estimatedTax.maximum) + indemnites,
            maximum: imposable * (1 - PAIE.estimatedTax.minimum) + indemnites
        };
    }

    function heuresSupHebdo(lignes, heuresSemaine = 40) {
        const limite = heuresSemaine * 3600;
        const cumuls = new Map();
        return [...lignes].sort((a, b) => a.service_date.localeCompare(b.service_date)).map(l => {
            const cle = cleSemaine(l.service_date);
            const avant = cumuls.get(cle) || 0;
            const payees = l.driving_seconds + l.work_seconds;
            cumuls.set(cle, avant + payees);
            return { ...l, overtime_seconds: Math.max(0, avant + payees - limite) - Math.max(0, avant - limite) };
        });
    }

    /**
     * Estimation du mois (annee, mois 1-12) à partir des totaux de journées.
     * Renvoie les mêmes montants que /salaire, regroupés par régime (Belgique / Luxembourg).
     */
    function salaireDuMois(lignesJours, annee, mois, maintenant = new Date()) {
        const debutMois = `${annee}-${String(mois).padStart(2, "0")}-01`;
        const joursDansMois = new Date(Date.UTC(annee, mois, 0)).getUTCDate();
        const finMois = `${annee}-${String(mois).padStart(2, "0")}-${String(joursDansMois).padStart(2, "0")}`;
        // Comme le bot : on prend les semaines entières autour du mois pour les heures sup.
        const debutEtendu = decalerDate(debutMois, -(jourSemaine(debutMois) - 1));
        const finEtendue = decalerDate(finMois, 7 - jourSemaine(finMois));
        const lignes = heuresSupHebdo(lignesJours.filter(l => l.service_date >= debutEtendu && l.service_date <= finEtendue))
            .filter(l => l.service_date >= debutMois && l.service_date <= finMois);

        const regimes = new Map();
        const vide = bareme => ({
            rates: bareme, seconds: 0, hourly: 0, holidaySeconds: 0, holidayDays: 0, holiday: 0,
            sundaySeconds: 0, sunday: 0, nightSeconds: 0, night: 0,
            overtimeSeconds: 0, overtime: 0, overnights: 0, overnight: 0, rgpt: 0
        });
        for (const l of lignes) {
            const b = baremePour(l.service_date);
            const sec = l.driving_seconds + l.work_seconds;
            const valeur = sec / 3600 * b.hourly;
            const ferie = Boolean(l.holiday);
            const dimanche = !ferie && jourSemaine(l.service_date) === 7;
            if (!regimes.has(b.country)) regimes.set(b.country, vide(b));
            const r = regimes.get(b.country);
            r.seconds += sec;
            r.hourly += valeur;
            if (ferie) {
                r.holidaySeconds += sec;
                r.holidayDays += sec > 0 ? 1 : 0;
                r.holiday += valeur * (b.holidaySupplementRate || 0);
            }
            if (dimanche) {
                r.sundaySeconds += sec;
                r.sunday += valeur * (b.sundaySupplementRate || 0);
            }
            r.nightSeconds += l.night_seconds;
            r.night += l.night_seconds / 3600 * b.hourly * (b.nightSupplementRate || 0);
            r.overtimeSeconds += l.overtime_seconds;
            r.overtime += l.overtime_seconds / 3600 * b.hourly * (b.overtimeSupplementRate || 0);
            r.overnights += l.overnight_count;
            r.overnight += l.overnight_count * b.overnight;
            r.rgpt += sec / 3600 * (b.rgptHourly || 0);
        }
        if (!regimes.size) {
            const b = baremePour(finMois);
            regimes.set(b.country, vide(b));
        }
        const liste = [...regimes.values()].sort((a, b) => a.rates.effectiveFrom.localeCompare(b.rates.effectiveFrom));
        const total = cle => liste.reduce((s, r) => s + r[cle], 0);
        const imposable = total("hourly");
        const supplements = total("holiday") + total("sunday") + total("night") + total("overtime");
        const indemnites = total("overnight") + total("rgpt");
        const brut = imposable + supplements + indemnites;

        const pays = { BE: { t: 0, s: 0, a: 0 }, LU: { t: 0, s: 0, a: 0 } };
        for (const r of liste) {
            const p = pays[r.rates.socialProfile || r.rates.country];
            p.t += r.hourly;
            p.s += r.holiday + r.sunday + r.night + r.overtime;
            p.a += r.overnight + r.rgpt;
        }
        const lu = pays.LU.t > 0 || pays.LU.a > 0 ? netLuxembourg(pays.LU.t, pays.LU.a, pays.LU.s) : null;
        const be = pays.BE.t > 0 || pays.BE.a > 0 ? netBelgique(pays.BE.t, pays.BE.a + pays.BE.s) : null;
        const netMin = (lu?.net || 0) + (be?.minimum || 0);
        const netMax = (lu?.net || 0) + (be?.maximum || 0);

        const aujourdHui = dateBxl(Math.floor(maintenant.getTime() / 1000));
        const moisCourant = aujourdHui.slice(0, 7) === debutMois.slice(0, 7);
        const projection = moisCourant ? brut / Number(aujourdHui.slice(8, 10)) * joursDansMois : null;

        return {
            regimes: liste, jours: lignes.length,
            imposable, supplements, indemnites, brut,
            luxembourg: lu, belgique: be, netMin, netMax, projection
        };
    }

    return {
        ZONE, TYPES, NOMS, ICONES, FINS, PAIE, FORMAT, VERSION,
        REGLAGES_DEFAUT, definirReglages, ajouterReglage,
        dateBxl, minuitBxl, jourSemaine, cleSemaine, decalerDate,
        secondesDeNuit, selectionFin, totauxJour,
        nouvelleJournee, changerActivite, arreterActivite, terminerJournee, rouvrirJournee,
        ajouterCreneau, supprimerCreneau,
        paquetSauvegarde, journeeValide,
        baremePour, netLuxembourg, netBelgique, heuresSupHebdo, salaireDuMois
    };
});
