// PrestaPointage : écran et stockage. Toute la logique de calcul est dans logique.js.
(function () {
    "use strict";
    const L = window.Logique;
    const VERSION_APP = "1.3.2";
    const CLE_JOURS = "prestapointage.jours";
        const $ = id => document.getElementById(id);
    const maintenant = () => Math.floor(Date.now() / 1000);

    // ------------------------------------------------------------ Stockage (sur le téléphone)
    function lireJours() {
        try { return JSON.parse(localStorage.getItem(CLE_JOURS)) || {}; } catch { return {}; }
    }
    let jours = lireJours();

    function enregistrer(jour, { toucher = true } = {}) {
        if (toucher) jour.updatedAt = Date.now();
        jours[jour.date] = jour;
        localStorage.setItem(CLE_JOURS, JSON.stringify(jours));
        rafraichir();
    }
    function supprimerJour(date) {
        delete jours[date];
        localStorage.setItem(CLE_JOURS, JSON.stringify(jours));
        rafraichir();
    }
    const journeeActive = () => Object.values(jours).find(j => !j.end) || null;

    // Barèmes réglés dans l'onglet Réglages (sinon : valeurs du bot)
    const CLE_REGLAGES = "prestapointage.baremes";
    let reglages;
    try {
        reglages = L.definirReglages(JSON.parse(localStorage.getItem(CLE_REGLAGES)));
    } catch {
        reglages = L.definirReglages(null);
    }
    function enregistrerReglages(liste) {
        reglages = L.definirReglages(liste);
        localStorage.setItem(CLE_REGLAGES, JSON.stringify(reglages));
        rafraichir();
    }

    // ------------------------------------------------------------ Mise en forme
    const fmtDuree = s => {
        s = Math.max(0, Math.round(s));
        return `${Math.floor(s / 3600)} h ${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}`;
    };
    const fmtChrono = s => {
        s = Math.max(0, Math.round(s));
        return `${Math.floor(s / 3600)}:${String(Math.floor(s % 3600 / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
    };
    const fmtHeure = t => new Date(t * 1000).toLocaleTimeString("fr-BE", { hour: "2-digit", minute: "2-digit" });
    const fmtDate = (iso, opts = { weekday: "long", day: "numeric", month: "long" }) =>
        new Date(iso + "T12:00:00Z").toLocaleDateString("fr-BE", { ...opts, timeZone: "UTC" });
    const fmtArgent = v => new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" }).format(v);
    const nomMois = (a, m) => new Date(Date.UTC(a, m - 1, 15)).toLocaleDateString("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
    const echapper = t => String(t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    // Valeur d'un <input type="datetime-local"> (heure du téléphone) <-> secondes
    const versChamp = t => {
        const d = new Date(t * 1000);
        d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
        return d.toISOString().slice(0, 16);
    };
    const depuisChamp = v => Math.floor(new Date(v).getTime() / 1000);

    // Heure tapée au clavier : « 6 », « 630 », « 0630 », « 6:30 », « 6h30 ».
    // C'est l'heure du téléphone, aujourd'hui ; si elle est encore à venir, c'est celle d'hier.
    function lireHeure(texte) {
        const m = String(texte).trim().match(/^(\d{1,2})(?:\s*[:hH.]\s*|)(\d{2})?$/);
        if (!m) return null;
        const h = Number(m[1]), min = Number(m[2] || 0);
        if (h > 23 || min > 59) return null;
        const d = new Date();
        d.setHours(h, min, 0, 0);
        if (d.getTime() / 1000 > maintenant() + 60) d.setDate(d.getDate() - 1);
        return Math.floor(d.getTime() / 1000);
    }
    function champHeureHtml(id, titre, videMaintenant = false) {
        return `<label class="champ">${titre}<input type="text" id="${id}" class="heure-tapee" autocomplete="off" autocapitalize="off"
            placeholder="${videMaintenant ? "vide = maintenant" : "ex. 6h30"}" maxlength="7"></label><p class="petit apercu" id="${id}-apercu">${videMaintenant ? "Maintenant" : "&nbsp;"}</p>`;
    }
    function decrireInstant(t) {
        const jour = L.dateBxl(t) === L.dateBxl(maintenant()) ? "aujourd'hui" : new Date(t * 1000).toLocaleDateString("fr-BE", { weekday: "long", day: "numeric", month: "long" });
        return `→ ${jour} à ${fmtHeure(t)}`;
    }
    function brancherHeure(id, videMaintenant = false, focus = true) {
        const champ = $(id);
        champ.addEventListener("input", () => {
            const vide = !champ.value.trim();
            const t = lireHeure(champ.value);
            $(id + "-apercu").textContent = vide ? (videMaintenant ? "Maintenant" : "") : t ? decrireInstant(t) : "Heure non reconnue (ex. 6h30, 0630 ou 6:30)";
        });
        if (focus) setTimeout(() => champ.focus(), 50);
    }
    function heureSaisie(id, videMaintenant = false) {
        const texte = $(id).value;
        if (!texte.trim()) {
            if (videMaintenant) return maintenant();
            throw new Error("Tape une heure, par exemple 6h30.");
        }
        const t = lireHeure(texte);
        if (!t) throw new Error("Heure non reconnue : tape par exemple 6h30, 0630 ou 6:30.");
        return t;
    }

    function toast(texte, type = "") {
        const el = $("toast");
        el.textContent = texte;
        el.className = "visible " + type;
        clearTimeout(toast.minuteur);
        toast.minuteur = setTimeout(() => { el.className = ""; }, 3500);
    }

    function essayer(action) {
        try { action(); } catch (e) { toast("❌ " + e.message, "erreur"); }
    }

    // ------------------------------------------------------------ Fenêtre générique
    function fenetre(titre, corpsHtml, boutons) {
        $("fenetre-titre").textContent = titre;
        $("fenetre-corps").innerHTML = corpsHtml;
        const zone = $("fenetre-boutons");
        zone.innerHTML = "";
        for (const b of boutons) {
            const el = document.createElement("button");
            el.type = "button";
            el.textContent = b.texte;
            el.className = b.classe || "secondaire";
            el.addEventListener("click", () => {
                if (!b.action) return $("fenetre").close();
                try {
                    if (b.action() !== false) $("fenetre").close();
                } catch (e) { toast("❌ " + e.message, "erreur"); }
            });
            zone.appendChild(el);
        }
        $("fenetre").showModal();
    }
    const fermer = { texte: "Annuler" };

    function choixActiviteHtml(nom, selection = "driving", avecAucune = false) {
        const aucune = avecAucune ? `<label><input type="radio" name="${nom}" value="" ${selection === "" ? "checked" : ""}> ▶️ Début de journée seulement (sans activité)</label>` : "";
        return `<div class="choix">${aucune}${L.TYPES.map(t => `<label><input type="radio" name="${nom}" value="${t}" ${t === selection ? "checked" : ""}> ${L.ICONES[t]} ${L.NOMS[t]}</label>`).join("")}</div>`;
    }
    const valeurRadio = nom => document.querySelector(`input[name="${nom}"]:checked`)?.value;

    // ------------------------------------------------------------ Onglet Journée
    function boutonsActivites(zone, auClic, actif = null) {
        zone.innerHTML = "";
        for (const t of L.TYPES) {
            const b = document.createElement("button");
            b.className = "activite " + t + (t === actif ? " courante" : "");
            b.innerHTML = `<span class="icone">${L.ICONES[t]}</span><span>${L.NOMS[t]}</span>`;
            b.disabled = t === actif;
            b.addEventListener("click", () => auClic(t));
            zone.appendChild(b);
        }
    }

    function commencer(type, quand) {
        const date = L.dateBxl(quand);
        const existant = jours[date];
        if (existant && existant.end) {
            // Même date de service : on reprend la journée (comme plusieurs sessions le même jour dans le bot).
            fenetre("Journée déjà terminée",
                `<p>Une journée du ${fmtDate(date)} existe déjà (terminée à ${fmtHeure(existant.end)}).</p><p>La reprendre et y ajouter cette activité ?</p>`,
                [fermer, { texte: "Reprendre", classe: "principal", action: () => {
                    const rouverte = L.rouvrirJournee(existant);
                    enregistrer(type ? L.changerActivite(rouverte, type, Math.max(quand, existant.end)) : rouverte);
                } }]);
            return;
        }
        enregistrer(L.nouvelleJournee(quand, type));
        toast(type ? `${L.ICONES[type]} Journée commencée` : "▶️ Journée commencée : choisis une activité");
    }

    function afficherJournee() {
        const jour = journeeActive();
        $("sans-journee").hidden = Boolean(jour);
        $("avec-journee").hidden = !jour;
        if (!jour) return;
        const t = maintenant();
        const tot = L.totauxJour(jour, t);
        $("jour-date").textContent = `${fmtDate(jour.date)} · depuis ${fmtHeure(jour.start)}`;
        $("activite-actuelle").textContent = jour.active ? `${L.ICONES[jour.active.type]} ${L.NOMS[jour.active.type]}` : "⏸️ Aucune activité";
        $("chrono-activite").textContent = jour.active ? fmtChrono(t - jour.active.start) : "—";
        $("amplitude").textContent = `Amplitude ${fmtDuree(tot.amplitude)}`;
        $("totaux-jour").innerHTML = totauxHtml(tot);
        boutonsActivites($("boutons-activites"), demanderChangement, jour.active?.type);
        $("arreter").disabled = !jour.active;
        $("liste-creneaux-jour").innerHTML = creneauxHtml(jour, false);
    }

    function totauxHtml(tot) {
        const cases = [
            ["🚛", "Conduite", tot.driving_seconds], ["🛠️", "Travail", tot.work_seconds],
            ["⏳", "Attente", tot.waiting_seconds], ["☕", "Repos", tot.rest_seconds]
        ];
        if (tot.ferry_train_seconds) cases.push(["🚢", "Bateau / train", tot.ferry_train_seconds]);
        if (tot.night_seconds) cases.push(["🌙", "Nuit (22h–6h)", tot.night_seconds]);
        return cases.map(([i, n, s]) => `<div><span>${i} ${n}</span><b>${fmtDuree(s)}</b></div>`).join("");
    }

    function creneauxHtml(jour, avecSuppression) {
        const lignes = jour.activities.map((a, i) =>
            `<li>${L.ICONES[a.type]} ${fmtHeure(a.start)} → ${fmtHeure(a.end)} <span class="petit">${fmtDuree(a.end - a.start)}</span>${avecSuppression ? ` <button type="button" class="mini" data-suppr="${i}" aria-label="Supprimer">✕</button>` : ""}</li>`);
        if (jour.active) lignes.push(`<li>${L.ICONES[jour.active.type]} ${fmtHeure(jour.active.start)} → en cours</li>`);
        return lignes.join("") || "<li class=\"petit\">Aucun créneau.</li>";
    }

    $("debut-passe").addEventListener("click", () => {
        fenetre("Début de journée à une heure passée",
            `${champHeureHtml("heure-debut", "Heure de début")}${choixActiviteHtml("type-debut", "", true)}`,
            [fermer, { texte: "Commencer", classe: "principal", action: () => {
                const quand = heureSaisie("heure-debut");
                commencer(valeurRadio("type-debut") || null, quand);
            } }]);
        brancherHeure("heure-debut");
    });

    // Toucher une activité : on demande toujours si c'est maintenant ou plus tôt.
    function demanderChangement(type) {
        const jour = journeeActive();
        const depuis = jour.active ? `${L.ICONES[jour.active.type]} ${L.NOMS[jour.active.type]} depuis ${fmtHeure(jour.active.start)}` : "";
        fenetre(`${L.ICONES[type]} Passer en ${L.NOMS[type]}`,
            `${depuis ? `<p class="petit">En cours : ${depuis}</p>` : ""}
             ${champHeureHtml("heure-activite", "Si c'était plus tôt, tape l'heure :")}`,
            [fermer,
             { texte: "🕓 À cette heure", action: () => {
                 enregistrer(L.changerActivite(journeeActive(), type, heureSaisie("heure-activite")));
             } },
             { texte: "▶️ Maintenant", classe: "principal", action: () => {
                 enregistrer(L.changerActivite(journeeActive(), type, maintenant()));
             } }]);
        brancherHeure("heure-activite", false, false);
    }

    $("changer-passe").addEventListener("click", () => {
        const jour = journeeActive();
        fenetre("Changer à une heure passée",
            `${champHeureHtml("heure-changer", "Heure du changement")}${choixActiviteHtml("type-changer", jour.active?.type === "driving" ? "work" : "driving")}`,
            [fermer, { texte: "Valider", classe: "principal", action: () => {
                const quand = heureSaisie("heure-changer");
                enregistrer(L.changerActivite(journeeActive(), valeurRadio("type-changer"), quand));
            } }]);
        brancherHeure("heure-changer");
    });

    $("arreter").addEventListener("click", () => essayer(() => enregistrer(L.arreterActivite(journeeActive(), maintenant()))));

    function choixFinHtml(selection = "overnight") {
        const options = [
            ["overnight", "🌙 Avec nuitée"], ["none", "🏠 Sans nuitée"],
            ["reduced_rest", "🛌 Repos hebdo réduit (2 nuitées + 8 h payées)"]
        ];
        return `<div class="choix">${options.map(([v, t]) => `<label><input type="radio" name="fin" value="${v}" ${v === selection ? "checked" : ""}> ${t}</label>`).join("")}</div>`;
    }

    $("fin-journee").addEventListener("click", () => {
        fenetre("Fin de journée",
            `${champHeureHtml("heure-fin", "Heure de fin", true)}${choixFinHtml()}`,
            [fermer, { texte: "Terminer la journée", classe: "danger", action: () => {
                const quand = heureSaisie("heure-fin", true);
                enregistrer(L.terminerJournee(journeeActive(), valeurRadio("fin"), quand));
                toast("🏁 Journée terminée et enregistrée sur le téléphone.");
            } }]);
        brancherHeure("heure-fin", true);
    });

    // ------------------------------------------------------------ Onglet Historique
    const auj = L.dateBxl(maintenant());
    let histMois = { a: Number(auj.slice(0, 4)), m: Number(auj.slice(5, 7)) };
    let salMois = { ...histMois };
    const decalerMois = (x, n) => {
        const d = new Date(Date.UTC(x.a, x.m - 1 + n, 1));
        return { a: d.getUTCFullYear(), m: d.getUTCMonth() + 1 };
    };
    const prefixe = x => `${x.a}-${String(x.m).padStart(2, "0")}`;

    function afficherHistorique() {
        $("hist-mois").textContent = nomMois(histMois.a, histMois.m);
        const liste = Object.values(jours).filter(j => j.date.startsWith(prefixe(histMois))).sort((a, b) => b.date.localeCompare(a.date));
        const t = maintenant();
        const somme = { driving_seconds: 0, work_seconds: 0, waiting_seconds: 0, rest_seconds: 0, ferry_train_seconds: 0, night_seconds: 0 };
        let nuitees = 0;
        for (const j of liste) {
            const tot = L.totauxJour(j, t);
            for (const k of Object.keys(somme)) somme[k] += tot[k];
            nuitees += tot.overnight_count;
        }
        $("hist-resume").innerHTML = liste.length ? totauxHtml(somme) + `<div><span>🌙 Nuitées</span><b>${nuitees}</b></div>` : "";
        $("hist-liste").innerHTML = liste.map(j => {
            const tot = L.totauxJour(j, t);
            const etat = !j.end ? "<span class=\"etat encours\">en cours</span>"
                : j.reporte ? "<span class=\"etat ok\">dans le bot</span>" : "<span class=\"etat attente\">à reporter</span>";
            const marques = (tot.overnight_count ? " 🌙".repeat(tot.overnight_count) : "") + (j.holiday ? " 🎉" : "");
            return `<li><button data-date="${j.date}">
                <span class="ligne1"><b>${fmtDate(j.date, { weekday: "short", day: "2-digit", month: "2-digit" })}</b>${marques} ${etat}</span>
                <span class="ligne2">🚛 ${fmtDuree(tot.driving_seconds)} · 🛠️ ${fmtDuree(tot.work_seconds)} · ⏳ ${fmtDuree(tot.waiting_seconds)}${tot.ferry_train_seconds ? ` · 🚢 ${fmtDuree(tot.ferry_train_seconds)}` : ""}</span>
            </button></li>`;
        }).join("") || "<li class=\"vide\">Aucune journée pointée dans l'appli ce mois-ci.</li>";
    }

    $("hist-liste").addEventListener("click", e => {
        const b = e.target.closest("button[data-date]");
        if (b) detailJour(b.dataset.date);
    });
    $("hist-prec").addEventListener("click", () => { histMois = decalerMois(histMois, -1); afficherHistorique(); });
    $("hist-suiv").addEventListener("click", () => { histMois = decalerMois(histMois, 1); afficherHistorique(); });

    function detailJour(date) {
        const jour = jours[date];
        if (!jour) return;
        const tot = L.totauxJour(jour, maintenant());
        const corps = `
            <p class="petit">${jour.end ? `${fmtHeure(jour.start)} → ${fmtHeure(jour.end)} · amplitude ${fmtDuree(tot.amplitude)}` : `Commencée à ${fmtHeure(jour.start)} · en cours`}</p>
            <div class="totaux">${totauxHtml(tot)}</div>
            <h3>Créneaux</h3>
            <ol class="creneaux" id="detail-creneaux">${creneauxHtml(jour, true)}</ol>
            <details><summary>➕ Ajouter un créneau oublié</summary>
                ${choixActiviteHtml("type-ajout", "work")}
                <label class="champ">Début<input type="datetime-local" id="ajout-debut" value="${versChamp(jour.end || jour.start)}"></label>
                <label class="champ">Fin<input type="datetime-local" id="ajout-fin" value="${versChamp((jour.end || jour.start) + 1800)}"></label>
                <button type="button" class="secondaire" id="ajout-creneau">Ajouter ce créneau</button>
            </details>
            ${jour.end ? `<h3>Fin de journée</h3>${choixFinHtml(jour.endType)}` : ""}
            <label class="case"><input type="checkbox" id="detail-ferie" ${jour.holiday ? "checked" : ""}> 🎉 Jour férié</label>
            ${jour.end ? `<label class="case"><input type="checkbox" id="detail-reporte" ${jour.reporte ? "checked" : ""}> ✅ Reportée dans le bot</label>` : ""}`;
        const boutons = [{ texte: "Fermer" }];
        if (jour.end && !journeeActive()) boutons.unshift({ texte: "Rouvrir", action: () => { enregistrer(L.rouvrirJournee(jours[date])); afficherOnglet("journee"); } });
        boutons.unshift({ texte: "🗑️ Supprimer", classe: "danger", action: () => {
            fenetre("Supprimer cette journée ?",
                `<p>La journée du ${fmtDate(date)} sera effacée de ce téléphone.</p>${jour.reporte ? "<p class=\"petit\">Elle reste dans le bot : supprime-la aussi là-bas si besoin.</p>" : ""}`,
                [fermer, { texte: "Supprimer", classe: "danger", action: () => supprimerJour(date) }]);
            return false;
        } });
        boutons.push({ texte: "Enregistrer", classe: "principal", action: () => {
            let suite = { ...jours[date] };
            if (suite.end) suite.endType = valeurRadio("fin") || suite.endType;
            suite.holiday = $("detail-ferie").checked;
            if ($("detail-reporte")) suite.reporte = $("detail-reporte").checked;
            enregistrer(suite);
        } });
        fenetre(fmtDate(date), corps, boutons);

        $("detail-creneaux").addEventListener("click", e => {
            const b = e.target.closest("button[data-suppr]");
            if (!b) return;
            enregistrer(L.supprimerCreneau(jours[date], Number(b.dataset.suppr)));
            $("fenetre").close();
            detailJour(date);
        });
        $("ajout-creneau").addEventListener("click", () => essayer(() => {
            const debut = depuisChamp($("ajout-debut").value);
            const fin = depuisChamp($("ajout-fin").value);
            if (fin > maintenant() + 60) throw new Error("Le créneau ne peut pas finir dans le futur.");
            enregistrer(L.ajouterCreneau(jours[date], { type: valeurRadio("type-ajout"), start: debut, end: fin }));
            $("fenetre").close();
            detailJour(date);
            toast("✅ Créneau ajouté");
        }));
    }

    $("ajout-jour").addEventListener("click", () => {
        const hier = L.decalerDate(L.dateBxl(maintenant()), -1);
        fenetre("Ajouter une journée oubliée",
            `<label class="champ">Date<input type="date" id="oubli-date" value="${hier}" max="${L.dateBxl(maintenant())}"></label>
             <p class="petit">Premier créneau de la journée (tu pourras en ajouter d'autres ensuite) :</p>
             ${choixActiviteHtml("type-oubli")}
             <div class="rangee"><label class="champ">Début<input type="time" id="oubli-debut" value="06:00"></label>
             <label class="champ">Fin<input type="time" id="oubli-fin" value="10:00"></label></div>`,
            [fermer, { texte: "Créer", classe: "principal", action: () => {
                const date = $("oubli-date").value;
                if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Choisis une date.");
                if (jours[date]) throw new Error("Cette journée existe déjà : ouvre-la dans l'historique pour ajouter un créneau.");
                const debut = depuisChamp(`${date}T${$("oubli-debut").value}`);
                let fin = depuisChamp(`${date}T${$("oubli-fin").value}`);
                if (fin <= debut) fin += 24 * 3600;
                if (fin > maintenant() + 60) throw new Error("La journée ne peut pas finir dans le futur.");
                let jour = { date, start: debut, end: fin, activities: [], active: null, endType: "none", holiday: false };
                jour = L.ajouterCreneau(jour, { type: valeurRadio("type-oubli"), start: debut, end: fin });
                enregistrer(jour);
                histMois = { a: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)) };
                setTimeout(() => detailJour(date), 50);
            } }]);
    });

    // ------------------------------------------------------------ Onglet Salaire
    function afficherSalaire() {
        $("sal-mois").textContent = nomMois(salMois.a, salMois.m);
        const t = maintenant();
        const lignes = Object.values(jours).map(j => L.totauxJour(j, t));
        let r;
        try {
            r = L.salaireDuMois(lignes, salMois.a, salMois.m);
        } catch (e) {
            $("sal-contenu").innerHTML = `<p class="vide">${echapper(e.message)}</p>`;
            return;
        }
        const mixte = r.regimes.length > 1;
        const pre = g => mixte ? `${g.rates.label} : ` : "";
        const pct = v => `${Math.round(v * 100)} %`;
        const bloc = (titre, lignesHtml) => `<div class="carte"><h3>${titre}</h3>${lignesHtml.map(l => `<p>${l}</p>`).join("")}</div>`;
        const sup = (titre, cleTaux, cleSec, cleMontant) => {
            const ok = r.regimes.filter(g => (g.rates[cleTaux] || 0) > 0);
            return ok.length ? bloc(titre, ok.map(g => `${pre(g)}${fmtDuree(g[cleSec])} × ${pct(g.rates[cleTaux])} = <b>${fmtArgent(g[cleMontant])}</b>`)) : "";
        };
        const html = [
            `<p class="petit">${r.jours} journée(s) pointée(s) dans l'appli · régime ${r.regimes.map(g => g.rates.label).join(" puis ")}</p>`,
            bloc("⏱️ Heures comptabilisées", r.regimes.map(g => `${pre(g)}${fmtDuree(g.seconds)} × ${fmtTaux(g.rates.hourly)} € = <b>${fmtArgent(g.hourly)}</b>`)),
            sup("🎉 Supplément jours fériés", "holidaySupplementRate", "holidaySeconds", "holiday"),
            sup("☀️ Supplément dimanche", "sundaySupplementRate", "sundaySeconds", "sunday"),
            sup("🌙 Heures de nuit", "nightSupplementRate", "nightSeconds", "night"),
            sup("⏫ Heures supplémentaires (au-delà de 40 h/semaine)", "overtimeSupplementRate", "overtimeSeconds", "overtime"),
            bloc("🌙 Nuitées", r.regimes.map(g => `${pre(g)}${g.overnights} × ${fmtTaux(g.rates.overnight)} € = <b>${fmtArgent(g.overnight)}</b>`)),
            r.regimes.some(g => g.rates.rgptHourly) ? bloc("🥾 Prime RGPT", r.regimes.filter(g => g.rates.rgptHourly).map(g => `${pre(g)}${fmtDuree(g.seconds)} × ${fmtTaux(g.rates.rgptHourly)} € = <b>${fmtArgent(g.rgpt)}</b>`)) : "",
            `<div class="totaux">
                <div><span>🧾 Base imposable</span><b>${fmtArgent(r.imposable)}</b></div>
                <div><span>🛡️ Suppléments exonérés</span><b>${fmtArgent(r.supplements)}</b></div>
                <div><span>✅ Indemnités non imposables</span><b>${fmtArgent(r.indemnites)}</b></div>
            </div>`,
            `<div class="carte total"><h3>💶 Total avant retenue</h3><p class="gros">${fmtArgent(r.brut)}</p></div>`,
            r.luxembourg ? bloc("🇱🇺 Retenues luxembourgeoises estimées", [`Cotisations : ${fmtArgent(r.luxembourg.socialContributions)}`, `Impôt (classe 1) : ${fmtArgent(r.luxembourg.incomeTax)}`]) : "",
            `<div class="carte total"><h3>💰 Salaire net estimé</h3><p class="gros">${fmtArgent(r.netMin)}${r.netMax !== r.netMin ? ` à ${fmtArgent(r.netMax)}` : ""}</p><p class="petit">Estimation indicative avant crédits d'impôt et régularisation.</p></div>`,
            r.projection !== null ? `<p class="petit">📈 Au rythme actuel, fin de mois : <b>${fmtArgent(r.projection)}</b> avant retenue.</p>` : ""
        ];
        $("sal-contenu").innerHTML = html.join("");
    }
    $("sal-prec").addEventListener("click", () => { salMois = decalerMois(salMois, -1); afficherSalaire(); });
    $("sal-suiv").addEventListener("click", () => { salMois = decalerMois(salMois, 1); afficherSalaire(); });

    // ------------------------------------------------------------ Onglet Réglages : barème
    const nomPays = { BE: "🇧🇪 Belgique", LU: "🇱🇺 Luxembourg" };
    const fmtTaux = v => v.toLocaleString("fr-BE", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    const fmtJour = iso => fmtDate(iso, { day: "numeric", month: "long", year: "numeric" });
    const reglageDu = iso => [...reglages].reverse().find(r => r.depuis <= iso) || null;
    let formulaireRempli = false;

    function afficherReglages() {
        const aujourdHui = L.dateBxl(maintenant());
        const actuel = reglageDu(aujourdHui);
        $("bareme-actuel").innerHTML = actuel
            ? `Barème en cours : <b>${nomPays[actuel.pays]}</b> · <b>${fmtTaux(actuel.horaire)} €</b>/h · nuitée <b>${fmtTaux(actuel.nuitee)} €</b>`
            : "Aucun barème pour aujourd'hui.";
        if (!formulaireRempli) {
            const base = actuel || reglages.at(-1);
            $("reg-pays").value = base.pays;
            $("reg-horaire").value = fmtTaux(base.horaire);
            $("reg-nuitee").value = fmtTaux(base.nuitee);
            $("reg-depuis").value = aujourdHui;
            formulaireRempli = true;
        }
        $("reg-liste").innerHTML = [...reglages].reverse().map(r =>
            `<li>Depuis le ${fmtJour(r.depuis)} : ${nomPays[r.pays]} · ${fmtTaux(r.horaire)} €/h · nuitée ${fmtTaux(r.nuitee)} €${reglages.length > 1 ? ` <button type="button" class="mini" data-depuis="${r.depuis}" aria-label="Supprimer">✕</button>` : ""}</li>`).join("");
    }

    // Quand on change de régime, on propose les valeurs habituelles de ce régime.
    $("reg-pays").addEventListener("change", () => {
        const dernier = [...reglages].reverse().find(r => r.pays === $("reg-pays").value)
            || L.REGLAGES_DEFAUT.find(r => r.pays === $("reg-pays").value);
        $("reg-horaire").value = fmtTaux(dernier.horaire);
        $("reg-nuitee").value = fmtTaux(dernier.nuitee);
    });

    // Accepte « 19,2270 » comme « 19.2270 » (et ignore les espaces).
    const nombre = v => {
        const texte = String(v).replace(/\s|€/g, "").replace(",", ".");
        return /^\d+(\.\d+)?$/.test(texte) ? Number(texte) : NaN;
    };
    $("reg-enregistrer").addEventListener("click", () => essayer(() => {
        const nouveau = {
            pays: $("reg-pays").value, horaire: nombre($("reg-horaire").value),
            nuitee: nombre($("reg-nuitee").value), depuis: $("reg-depuis").value
        };
        enregistrerReglages(L.ajouterReglage(reglages, nouveau));
        toast(`✅ Barème enregistré à partir du ${fmtJour(nouveau.depuis)}`);
    }));

    $("reg-liste").addEventListener("click", e => {
        const b = e.target.closest("button[data-depuis]");
        if (!b) return;
        fenetre("Supprimer ce barème ?", `<p>Le barème qui commence le ${fmtJour(b.dataset.depuis)} sera retiré. Les journées concernées reprendront le barème précédent.</p>`,
            [fermer, { texte: "Supprimer", classe: "danger", action: () => {
                enregistrerReglages(reglages.filter(r => r.depuis !== b.dataset.depuis));
            } }]);
    });

    $("reg-defaut").addEventListener("click", () => {
        fenetre("Remettre les valeurs du bot ?",
            `<p>${L.REGLAGES_DEFAUT.map(r => `Depuis le ${fmtJour(r.depuis)} : ${nomPays[r.pays]} · ${fmtTaux(r.horaire)} €/h · nuitée ${fmtTaux(r.nuitee)} €`).join("<br>")}</p>`,
            [fermer, { texte: "Remettre", classe: "principal", action: () => {
                localStorage.removeItem(CLE_REGLAGES);
                formulaireRempli = false;
                enregistrerReglages(null);
            } }]);
    });

    // ------------------------------------------------------------ Onglet Réglages : sauvegarde
    const nonReportes = () => Object.values(jours).filter(j => j.end && !j.reporte).sort((a, b) => a.date.localeCompare(b.date));

    function afficherReport() {
        const liste = nonReportes();
        $("report-etat").textContent = liste.length
            ? `${liste.length} journée(s) terminée(s) pas encore reportée(s) dans le bot :`
            : "✅ Toutes les journées terminées sont marquées comme reportées.";
        $("report-liste").innerHTML = liste.map(j => `<li><button type="button" class="lien" data-date="${j.date}">${fmtDate(j.date, { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" })}</button></li>`).join("");
    }
    $("report-liste").addEventListener("click", e => {
        const b = e.target.closest("button[data-date]");
        if (b) detailJour(b.dataset.date);
    });

    function nomFichier() {
        const d = new Date();
        const p = n => String(n).padStart(2, "0");
        return `prestapointage-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
    }

    $("exporter").addEventListener("click", async () => {
        const paquet = L.paquetSauvegarde(Object.values(jours));
        paquet.baremes = reglages;
        const fichier = new File([JSON.stringify(paquet, null, 1)], nomFichier(), { type: "application/json" });
        // Sur Android : menu « Partager » (Drive, e-mail, Discord…). Sinon : téléchargement.
        if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
            try { await navigator.share({ files: [fichier], title: "Sauvegarde PrestaPointage" }); return; } catch (e) { if (e.name === "AbortError") return; }
        }
        const lien = document.createElement("a");
        lien.href = URL.createObjectURL(fichier);
        lien.download = fichier.name;
        lien.click();
        setTimeout(() => URL.revokeObjectURL(lien.href), 5000);
    });

    $("importer").addEventListener("click", () => $("fichier-import").click());
    $("fichier-import").addEventListener("change", async () => {
        const f = $("fichier-import").files[0];
        $("fichier-import").value = "";
        if (!f) return;
        try {
            const data = JSON.parse(await f.text());
            if (!data || data.format !== L.FORMAT || !Array.isArray(data.days)) throw new Error("Ce fichier n'est pas une sauvegarde PrestaPointage.");
            let ajoutes = 0, gardes = 0, invalides = 0;
            for (const j of data.days) {
                if (!L.journeeValide(j)) { invalides += 1; continue; }
                // Une journée déjà présente sur le téléphone n'est jamais écrasée.
                if (jours[j.date]) { gardes += 1; continue; }
                if (!j.end && journeeActive()) { invalides += 1; continue; }
                jours[j.date] = j;
                ajoutes += 1;
            }
            localStorage.setItem(CLE_JOURS, JSON.stringify(jours));
            // Barèmes de la sauvegarde : repris seulement si aucun barème n'a encore été réglé sur ce téléphone.
            if (Array.isArray(data.baremes) && !localStorage.getItem(CLE_REGLAGES)) {
                try { enregistrerReglages(data.baremes); formulaireRempli = false; } catch { /* barèmes illisibles : on garde ceux du bot */ }
            }
            rafraichir();
            toast(`✅ ${ajoutes} journée(s) restaurée(s)${gardes ? `, ${gardes} déjà présente(s) gardée(s)` : ""}${invalides ? `, ${invalides} illisible(s) ignorée(s)` : ""}.`);
        } catch (e) {
            toast("❌ " + (e instanceof SyntaxError ? "Fichier illisible." : e.message), "erreur");
        }
    });

    async function etatStockage() {
        let texte = `${Object.keys(jours).length} journée(s) enregistrée(s) sur ce téléphone.`;
        try {
            if (navigator.storage?.persist) {
                const ok = await navigator.storage.persist();
                texte += ok ? " Stockage protégé ✅" : " (Android peut effacer les données si le téléphone manque de place : installe l'appli sur l'écran d'accueil.)";
            }
        } catch { /* rien */ }
        $("stockage-etat").textContent = texte;
    }

    // ------------------------------------------------------------ Navigation et rafraîchissement
    let ongletActuel = "journee";
    function afficherOnglet(nom) {
        ongletActuel = nom;
        document.querySelectorAll(".vue").forEach(v => v.classList.toggle("active", v.id === "vue-" + nom));
        document.querySelectorAll(".onglets button").forEach(b => b.classList.toggle("actif", b.dataset.vue === nom));
        rafraichir();
        window.scrollTo(0, 0);
    }
    document.querySelectorAll(".onglets button").forEach(b => b.addEventListener("click", () => afficherOnglet(b.dataset.vue)));

    function rafraichir() {
        const n = nonReportes().length;
        $("pastille").hidden = !n;
        $("pastille").textContent = n;
        $("reseau").textContent = navigator.onLine ? "🟢 En ligne" : "⚪ Hors ligne · tout est enregistré sur le téléphone";
        if (ongletActuel === "journee") afficherJournee();
        if (ongletActuel === "historique") afficherHistorique();
        if (ongletActuel === "salaire") afficherSalaire();
        if (ongletActuel === "reglages") { afficherReglages(); afficherReport(); etatStockage(); }
    }

    boutonsActivites($("boutons-debut"), type => essayer(() => commencer(type, maintenant())));
    $("debut-journee").addEventListener("click", () => essayer(() => commencer(null, maintenant())));
    $("version").textContent = VERSION_APP;
    window.addEventListener("online", rafraichir);
    window.addEventListener("offline", rafraichir);
    // Une autre fenêtre de l'appli a modifié les données
    window.addEventListener("storage", e => { if (e.key === CLE_JOURS) { jours = lireJours(); rafraichir(); } });
    setInterval(() => { if (ongletActuel === "journee" && journeeActive()) afficherJournee(); }, 1000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) rafraichir(); });
    rafraichir();

    if ("serviceWorker" in navigator && location.protocol !== "file:") {
        // updateViaCache "none" : vérifie sw.js en ligne à chaque ouverture, sans copie du navigateur.
        navigator.serviceWorker.register("sw.js", { updateViaCache: "none" })
            .then(reg => reg.update())
            .catch(e => console.warn("Service worker non installé :", e));
        // Quand la nouvelle version prend la main, on recharge une fois pour l'afficher tout de suite.
        let rechargee = false;
        const dejaInstallee = Boolean(navigator.serviceWorker.controller);
        navigator.serviceWorker.addEventListener("controllerchange", () => {
            if (rechargee || !dejaInstallee) return;
            rechargee = true;
            location.reload();
        });
    }
})();
