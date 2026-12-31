// =============================================================================
// auto/index.ts : les tâches AUTOMATIQUES de ton tableau de bord santé.
// -----------------------------------------------------------------------------
// Cette "Edge Function" est appelée toutes les heures par l'horloge de la base
// (pg_cron, voir auto.sql). À chaque appel, elle regarde l'heure de Paris et
// décide quoi faire, comme un automate cyclique qui teste ses conditions :
//
//   - tous les jours entre 8 h et 11 h  -> message du matin du coach (une fois par jour)
//   - le dimanche à partir de 20 h      -> e-mail "bilan de la semaine" (cette semaine vs la précédente)
//   - le 1er du mois à partir de 8 h    -> e-mail "bilan du mois" (mois dernier vs celui d'avant)
//   - entre 9 h et 21 h                 -> si le téléphone n'a rien envoyé depuis 6 h : e-mail d'alerte
//
// Tout cela est fait POUR CHAQUE COMPTE (Paul et les amis invités), avec les réglages de chacun ;
// les e-mails ne partent qu'au compte principal (le premier créé) : limite de l'offre gratuite de Resend.
//
// La table "auto_envois" garde la trace de chaque envoi : comme la fonction est
// appelée toutes les heures, elle évite ainsi d'envoyer deux fois la même chose.
//
// La page peut aussi l'appeler avec { forcer: "semaine" | "mois" | "matin" }
// (boutons "Tester") : il faut alors être connecté, et l'envoi se fait tout de suite.
//
// Secrets utilisés (Supabase > Edge Functions > Secrets) :
//   GEMINI_API_KEY : clé de l'IA Gemini (déjà en place pour le coach)
//   RESEND_API_KEY : clé du service d'e-mails Resend (créée par Paul)
// =============================================================================

// ---------- Réglages ----------
const PAGE = "https://pauldubernard.github.io/sante/";      // lien mis dans les e-mails
const EXPEDITEUR = "Santé Sync <onboarding@resend.dev>";     // adresse d'envoi gratuite de Resend
const MODELES = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-3.5-flash",
  "gemini-2.5-flash-lite", "gemini-2.5-flash"];               // modèles essayés dans l'ordre (comme le coach)
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];    // getUTCDay() -> nom
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

// En-têtes CORS : autorisent la page (autre site) à appeler la fonction pour les tests
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, "Content-Type": "application/json" } });

// ---------- Accès à la base avec la clé SECRÈTE ----------
// Contrairement au coach (qui agit "en tant que Paul"), cette fonction tourne seule,
// sans personne de connecté : elle utilise donc la clé secrète du projet, fournie
// automatiquement par Supabase. Cette clé ne quitte jamais le serveur.
const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const SECRETE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||                       // ancienne clé (format JWT)
  Object.values(JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}"))[0] as string; // nouvelle clé "sb_secret_..."
const ENTETES: Record<string, string> = { apikey: SECRETE };
if (SECRETE?.startsWith("eyJ")) ENTETES.Authorization = `Bearer ${SECRETE}`;      // une clé JWT passe aussi dans Authorization

// Lit la base (API REST de Supabase) et renvoie le JSON
async function lire(chemin: string) {
  const r = await fetch(`${URL_BASE}/rest/v1/${chemin}`, { headers: ENTETES });
  if (!r.ok) throw new Error(`Lecture ${chemin.split("?")[0]} : ${r.status} ${await r.text()}`);
  return r.json();
}
// Écrit dans la base ; "prefer" règle le comportement en cas de doublon
async function ecrire(table: string, lignes: unknown, prefer = "return=minimal") {
  const r = await fetch(`${URL_BASE}/rest/v1/${table}`, {
    method: "POST",
    headers: { ...ENTETES, "Content-Type": "application/json", Prefer: prefer },
    body: JSON.stringify(lignes),
  });
  if (!r.ok) throw new Error(`Écriture ${table} : ${r.status} ${await r.text()}`);
  return prefer.includes("representation") ? r.json() : null;
}

// ---------- Anti-doublon ----------
// Essaie d'ajouter (genre, période) dans auto_envois. Si la ligne existe déjà,
// la base l'ignore et renvoie une liste vide : la tâche a déjà été faite.
// (la "période" commence par l'identifiant du compte : chaque personne a ses propres envois)
async function reserver(genre: string, periode: string): Promise<boolean> {
  const r = await ecrire("auto_envois?on_conflict=genre,periode", { genre, periode },
    "resolution=ignore-duplicates,return=representation");
  return (r as unknown[]).length > 0;                         // true = première fois, on peut y aller
}
// Si la tâche a échoué, on efface la réservation pour réessayer à l'heure suivante
const liberer = (genre: string, periode: string) =>
  fetch(`${URL_BASE}/rest/v1/auto_envois?genre=eq.${genre}&periode=eq.${encodeURIComponent(periode)}`,
    { method: "DELETE", headers: ENTETES });

// ---------- Dates à l'heure de Paris ----------
// Le serveur est réglé en temps universel (UTC) ; on calcule la date et l'heure à Paris.
function maintenantParis() {
  const f = new Intl.DateTimeFormat("fr-CA", {               // "fr-CA" écrit les dates en AAAA-MM-JJ
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  const jour = `${p.year}-${p.month}-${p.day}`;               // ex. "2026-12-21"
  return { jour, heure: Number(p.hour), date: enDate(jour) };
}
// "AAAA-MM-JJ" -> objet Date (à minuit UTC, ce qui suffit pour compter les jours)
const enDate = (s: string) => new Date(s + "T00:00:00Z");
// objet Date -> "AAAA-MM-JJ"
const iso = (d: Date) => d.toISOString().slice(0, 10);
// Ajoute n jours (n peut être négatif)
const plus = (d: Date, n: number) => new Date(d.getTime() + n * 86400000);
// "2026-12-21" -> "21 décembre"
const joli = (d: Date) => `${d.getUTCDate()} ${MOIS[d.getUTCMonth()]}`;

// =============================================================================
// Programme principal : appelé toutes les heures (ou par un bouton "Tester")
// =============================================================================
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });   // "pré-vol" du navigateur
  try {
    const corps = await req.json().catch(() => ({})) as { forcer?: string };
    const forcer = corps.forcer;                                // tâche demandée par un bouton de la page
    let moiId = "";                                             // identifiant de la personne qui teste (si test forcé)

    // Un test forcé n'est permis qu'à une personne connectée (sinon n'importe qui pourrait déclencher des e-mails)
    if (forcer) {
      const moi = await fetch(`${URL_BASE}/auth/v1/user`, {
        headers: { apikey: req.headers.get("apikey") ?? "", Authorization: req.headers.get("Authorization") ?? "" },
      });
      if (!moi.ok) return json({ erreur: "Non connecté" }, 401);
      moiId = (await moi.json()).id;                            // seul ce compte sera traité
    }

    const P = maintenantParis();                                // date et heure de Paris
    const jsem = P.date.getUTCDay();                            // 0 = dimanche ... 6 = samedi
    const fait: string[] = [];                                  // compte rendu (visible dans les journaux)

    // Liste des comptes (on en a peu : une seule page de 100 suffit).
    // Le PREMIER compte créé est le « compte principal » (Paul) : c'est le seul qui reçoit
    // des e-mails, car l'offre gratuite de Resend n'écrit qu'à l'adresse du titulaire.
    const tous = (await fetch(`${URL_BASE}/auth/v1/admin/users?per_page=100`, { headers: ENTETES }).then((r) => r.json()))
      .users as { id: string; email: string; created_at: string }[];
    tous.sort((a, b) => a.created_at.localeCompare(b.created_at));
    const principal = tous[0]?.id;
    // Test forcé : uniquement pour la personne qui a appuyé sur le bouton
    const comptes = forcer ? tous.filter((u) => u.id === moiId) : tous;

    for (const user of comptes) {
      // Réglages de CETTE personne (page Paramètres, rangés dans sa fiche) ; valeurs par défaut sinon
      const fiche = (await lire(`releves?select=donnees&user_id=eq.${user.id}&categorie=eq.fiche&limit=1`) as { donnees: any }[])[0]?.donnees;
      const E = { matin: true, heureMatin: 8, semaine: true, mois: true, alerte: true, delai: 6, ...(fiche?.reglages?.envois || {}) };
      const mails = user.id === principal;                      // e-mails seulement pour le compte principal (offre gratuite)
      const qui = prenomDe(fiche, user.email);                  // pour le compte rendu

      // Tâche générique : réserve la période, exécute, libère en cas d'échec
      const tache = async (genre: string, periode: string, condition: boolean, action: () => Promise<string>) => {
        if (forcer ? forcer !== genre : !condition) return;    // pas le moment
        const cle = `${user.id}:${periode}`;                   // période propre à ce compte
        if (!forcer && !(await reserver(genre, cle))) return;  // déjà fait pour cette période
        try { fait.push(`${qui} : ${await action()}`); }
        catch (e) {
          if (!forcer) await liberer(genre, cle);              // on réessaiera à l'heure suivante
          fait.push(`${qui} / ${genre} : ERREUR ${(e as Error).message}`);
          console.log(`${qui} / ${genre} : ${(e as Error).message}`);
        }
      };

      // Lecture des données une seule fois, seulement si une tâche en a besoin
      let donnees: Awaited<ReturnType<typeof charger>> | null = null;
      const D = async () => donnees ??= await charger(P.date, user);

      // 1) Message du matin, dans les 3 h qui suivent l'heure choisie (8 h par défaut), s'il est activé
      await tache("matin", P.jour, E.matin && P.heure >= E.heureMatin && P.heure < E.heureMatin + 3, async () => matin(await D(), P.date));
      // 2) Bilan de la semaine (e-mail), le dimanche à partir de 20 h
      await tache("semaine", P.jour, mails && E.semaine && jsem === 0 && P.heure >= 20, async () => bilan(await D(), "semaine", P.date));
      // 3) Bilan du mois (e-mail), le 1er à partir de 8 h
      await tache("mois", P.jour.slice(0, 7), mails && E.mois && P.date.getUTCDate() === 1 && P.heure >= 8, async () => bilan(await D(), "mois", P.date));
      // 4) Synchro arrêtée (e-mail) : vérifiée entre 9 h et 21 h, au plus un e-mail par jour
      if (!forcer && mails && E.alerte && P.heure >= 9 && P.heure < 21) {
        // dernier envoi du TÉLÉPHONE de cette personne (fiche et programme, écrits par la page, ne comptent pas)
        const der = await lire(`releves?select=maj&user_id=eq.${user.id}&categorie=not.in.(fiche,programme,resume,muscu,muscu_photo)&order=maj.desc&limit=1`) as { maj: string }[];
        const heures = der[0] ? (Date.now() - new Date(der[0].maj).getTime()) / 36e5 : 0;   // heures sans nouvelles
        await tache("synchro", P.jour, heures > E.delai, async () => alerteSynchro(await D(), heures));
      }
    }

    console.log(`Paris ${P.jour} ${P.heure} h : ${fait.join(" | ") || "rien à faire"}`);
    return json({ ok: true, fait });
  } catch (e) {
    console.log(String((e as Error).message ?? e));
    return json({ erreur: String((e as Error).message ?? e) }, 500);
  }
});

// =============================================================================
// Chargement des données (les 75 derniers jours suffisent pour tous les calculs)
// =============================================================================
async function charger(auj: Date, user: { id: string; email: string }) {
  // a) Le compte traité (identifiant pour écrire au coach, e-mail pour les bilans) est fourni par la boucle principale

  // b) Les relevés récents, lus par paquets de 1000 (limite de l'API)
  const debut = iso(plus(auj, -75));
  const cats = "pas,seances,sommeil,sommeil_samsung,energie,fc_samsung,bpm_jour,activite_samsung,temp_nuit,spo2_nuit,hydratation,muscu";   // muscu = séries notées dans la page Machines
  const rel: { categorie: string; donnees: any }[] = [];
  for (let o = 0; ; o += 1000) {
    const lot = await lire(`releves?select=categorie,donnees&user_id=eq.${user.id}&categorie=in.(${cats})&cle=gte.${debut}&order=cle&limit=1000&offset=${o}`);
    rel.push(...lot);
    if (lot.length < 1000) break;
  }
  // c) Les fiches qui ne sont pas datées : profil Samsung, fiche du coach, programme
  const fixes = await lire(`releves?select=categorie,donnees&user_id=eq.${user.id}&categorie=in.(profil,fiche,programme)`) as
    { categorie: string; donnees: any }[];

  // Regroupe par catégorie : { pas: [...], seances: [...], ... }
  const D: Record<string, any[]> = {};
  for (const r of rel) (D[r.categorie] ||= []).push(r.donnees);
  for (const c of cats.split(",")) D[c] ||= [];
  // Calories exactes de Samsung : remplacent l'estimation du jour (comme dans la page)
  const act = new Map(D.activite_samsung.map((x) => [x.d, x]));
  D.pas.forEach((j) => { const a = act.get(j.d); if (a?.kcal_act != null) { j.kcal = a.kcal_act; j.exact = true; } });
  // Salle de sport : Samsung l'envoie en « autre sport » (confirmé par Paul)
  D.seances.forEach((s) => { if (s.s === "Musculation" || s.s === "Autre sport") s.s = "Salle de sport"; });
  const fixe = (c: string) => fixes.find((x) => x.categorie === c)?.donnees ?? null;
  const fiche = fixe("fiche");
  const prenom = prenomDe(fiche, user.email);                   // prénom noté dans Profil (ou deviné depuis l'e-mail)
  return { user, D, profil: fixe("profil"), fiche, programme: fixe("programme"), prenom };
}
type Donnees = Awaited<ReturnType<typeof charger>>;

// ---------- Petits outils de calcul ----------
const moyenne = (t: number[]) => t.length ? t.reduce((a, b) => a + b, 0) / t.length : null;
const dormi = (n: any) => (n.profond || 0) + (n.rem || 0) + (n.leger || 0);          // minutes de sommeil réel
const nf = (n: number) => Math.round(n).toLocaleString("fr-FR");                      // 12345 -> "12 345"
const heures = (m: number) => `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, "0")}`; // 452 -> "7 h 32"

// Chiffres clés entre deux dates incluses (même calcul que le bilan de la page)
function chiffres(D: Record<string, any[]>, a: string, b: string) {
  const dans = (x: any, k = "d") => x[k]?.slice(0, 10) >= a && x[k]?.slice(0, 10) <= b;
  const pas = D.pas.filter((x) => dans(x)), se = D.seances.filter((x) => dans(x, "t")), nuits = D.sommeil.filter((x) => dans(x));
  const repos = (D.fc_samsung.length ? D.fc_samsung : D.bpm_jour).filter((x) => dans(x)).map((x) => x.min);
  return {
    pas: moyenne(pas.map((x) => x.p)),                                       // pas par jour
    km: pas.reduce((s, x) => s + (x.km || 0), 0),                           // km à pied
    sport: se.reduce((s, x) => s + (x.min || 0), 0),                        // minutes de sport
    seances: se.length,                                                     // nombre de séances
    sommeil: moyenne(nuits.map(dormi)),                                     // minutes de sommeil par nuit
    score: moyenne(D.sommeil_samsung.filter((x) => dans(x) && x.score != null).map((x) => x.score)),
    energie: moyenne(D.energie.filter((x) => dans(x)).map((x) => x.v)),
    repos: moyenne(repos),                                                  // cœur au plus bas
    kcal: moyenne(pas.filter((x) => x.exact).map((x) => x.kcal)),          // calories actives (chiffres Samsung seulement)
  } as Record<string, number | null>;
}
// [clé, libellé, mise en forme, sens] ; sens +1 = plus haut c'est mieux, -1 = plus bas c'est mieux
const METRIQUES: [string, string, (v: number) => string, number][] = [
  ["pas", "Pas par jour", nf, 1], ["km", "Km à pied", nf, 1], ["sport", "Minutes de sport", nf, 1],
  ["seances", "Séances de sport", nf, 1], ["sommeil", "Sommeil par nuit", heures, 1],
  ["score", "Score de sommeil", nf, 1], ["energie", "Score d'énergie", nf, 1],
  ["repos", "Cœur au plus bas", (v) => nf(v) + " BPM", -1], ["kcal", "Calories actives / jour", nf, 1],
];

// =============================================================================
// E-MAIL BILAN (semaine ou mois)
// =============================================================================
async function bilan(d: Donnees, type: "semaine" | "mois", auj: Date) {
  // Périodes comparées
  let a: Date, b: Date, a2: Date, b2: Date, titre: string;
  if (type === "semaine") {
    // Le dimanche (envoi normal) : la semaine qui se termine, du lundi à aujourd'hui.
    // Un autre jour (bouton "Tester") : la dernière semaine complète.
    a = plus(auj, -((auj.getUTCDay() + 6) % 7));                            // lundi de cette semaine
    if (auj.getUTCDay() !== 0) a = plus(a, -7);                             // pas dimanche : semaine d'avant (complète)
    b = plus(a, 6);                                                         // dimanche
    a2 = plus(a, -7); b2 = plus(b, -7);                                     // la semaine d'avant, pour comparer
    titre = `Ta semaine du ${joli(a)} au ${joli(b)}`;
  } else {
    // Le mois dernier entier, comparé au mois d'avant
    a = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth() - 1, 1));
    b = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth(), 0));     // jour 0 = dernier jour du mois précédent
    a2 = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth() - 2, 1));
    b2 = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth() - 1, 0));
    titre = `Ton mois de ${MOIS[a.getUTCMonth()]} ${a.getUTCFullYear()}`;
  }
  const N = chiffres(d.D, iso(a), iso(b)), A = chiffres(d.D, iso(a2), iso(b2));

  // Tableau comparatif + listes "en progrès" / "en baisse"
  const lignes: string[] = [], mieux: string[] = [], moins: string[] = [], texte: string[] = [];
  for (const [k, nom, f, sens] of METRIQUES) {
    const n = N[k], av = A[k];
    if (n == null) continue;                                               // pas de donnée sur la période
    const ev = av ? (n - av) / av * 100 : null;                            // évolution en %
    const bon = ev == null ? null : ev * sens > 2 ? true : ev * sens < -2 ? false : null;   // ±2 % = stable
    if (bon === true) mieux.push(nom.toLowerCase()); if (bon === false) moins.push(nom.toLowerCase());
    const couleur = bon === true ? "#1a9e55" : bon === false ? "#d63c3c" : "#888";
    const evo = ev == null ? "" : `${ev >= 0 ? "↑ +" : "↓ −"}${Math.abs(ev).toFixed(0)} %`;
    lignes.push(`<tr><td style="padding:6px 8px">${nom}</td><td style="padding:6px 8px"><b>${f(n)}</b></td>` +
      `<td style="padding:6px 8px;color:#888">${av != null ? f(av) : "–"}</td><td style="padding:6px 8px;color:${couleur}">${evo}</td></tr>`);
    texte.push(`${nom} : ${f(n)} (avant ${av != null ? f(av) : "?"}, ${evo || "pas de comparaison"})`);
  }

  // Avancement du programme d'entraînement sur la période (s'il y en a un)
  const prog = d.programme ? avancementPeriode(d.programme, d.D.seances, iso(a), iso(b)) : null;

  // Petit mot du coach (Gemini) : encourageant, avec 2 conseils concrets
  let mot = "";
  try {
    mot = await gemini(`Tu es ${nomDuCoach(d)} coach santé de ${d.prenom} (tutoiement, français, bienveillant et motivant).
Voici son bilan ${type === "semaine" ? "de la semaine" : "du mois"} comparé à la période précédente :
${texte.join("\n")}
${prog ? "Programme d'entraînement : " + prog : ""}
${ficheTexte(d)}
Écris 4 à 6 phrases : ce qui va bien (avec chiffres), ce qui a baissé sans culpabiliser, puis 2 conseils concrets
pour ${type === "semaine" ? "la semaine qui vient" : "le mois qui vient"}. Texte simple, sans titre, sans markdown.`);
  } catch (e) { console.log("Mot du coach : " + (e as Error).message); }   // l'e-mail part quand même sans

  const resume = (mieux.length ? `En progrès : ${mieux.slice(0, 4).join(", ")}. ` : "") +
    (moins.length ? `En baisse : ${moins.slice(0, 4).join(", ")}.` : (mieux.length ? "Rien en baisse, bravo !" : "Tout est stable."));
  const html = gabarit(titre, `
    <p style="color:#555;margin:0 0 12px">Comparé ${type === "semaine" ? "à la semaine d'avant" : `à ${MOIS[a2.getUTCMonth()]}`}.</p>
    <p style="font-size:16px"><b>${resume}</b></p>
    <table style="border-collapse:collapse;width:100%;font-size:14px">
      <tr style="background:#f2f4f7;text-align:left"><th style="padding:6px 8px"></th><th style="padding:6px 8px">${type === "semaine" ? "Cette semaine" : "Ce mois"}</th>
      <th style="padding:6px 8px">Avant</th><th style="padding:6px 8px">Évolution</th></tr>${lignes.join("")}</table>
    ${prog ? `<p style="margin-top:16px">🏋️ <b>Programme :</b> ${echapper(prog)}</p>` : ""}
    ${mot ? `<div style="margin-top:16px;padding:12px 14px;background:#eef6ff;border-radius:12px">💬 <b>Le mot du coach</b><br>${echapper(mot).replace(/\n/g, "<br>")}</div>` : ""}`);
  await envoyerMail(d.user.email, `${titre} : ${resume}`, html);
  return `${type} : e-mail envoyé`;
}

// =============================================================================
// MESSAGE DU MATIN (rangé dans la discussion du coach ; le téléphone le notifie)
// =============================================================================
async function matin(d: Donnees, auj: Date) {
  const D = d.D, j = (n: number) => iso(plus(auj, n));      // j(0) = aujourd'hui, j(-1) = hier
  // Résumé des 14 derniers jours, une ligne par jour
  const lignes: string[] = [];
  for (let i = 14; i >= 0; i--) {
    const k = j(-i), m: string[] = [];
    const p = D.pas.find((x) => x.d === k); if (p) m.push(`${p.p} pas${p.kcal ? ", " + p.kcal + " kcal actives" : ""}`);
    const n = D.sommeil.find((x) => x.d === k); if (n) m.push(`nuit ${heures(dormi(n))} (couché ${n.couche}, levé ${n.leve})`);
    const sc = D.sommeil_samsung.find((x) => x.d === k); if (sc?.score != null) m.push(`score sommeil ${sc.score}`);
    const en = D.energie.find((x) => x.d === k); if (en) m.push(`énergie ${en.v}/100`);
    const fc = D.fc_samsung.find((x) => x.d === k); if (fc) m.push(`cœur au plus bas ${fc.min}`);
    const se = D.seances.filter((x) => x.t.startsWith(k));
    if (se.length) m.push("sport : " + se.map((s) => `${s.s} ${s.min} min${s.bpm ? " BPM moy " + s.bpm : ""}`).join(", "));
    // Exercices de salle notés ce jour-là (x.txt = texte préparé par la page, cardio compris) : « Presse à cuisses 12×80 kg, 12×80 kg (trop dur) »
    const mu = D.muscu.filter((x) => x.t?.startsWith(k) && x.s?.length);
    if (mu.length) m.push("machines : " + mu.map((x) => `${x.nom} ${x.txt ?? x.s.map((s: any) => `${s.m ? "max " : ""}${s.r}×${s.k} kg`).join(", ")}` +
      (({ f: " (facile)", b: " (bien)", d: " (trop dur)" } as Record<string, string>)[x.f] ?? "")).join(" ; "));
    if (m.length) lignes.push(`${k} (${JOURS[enDate(k).getUTCDay()]}) : ${m.join(" | ")}`);
  }
  const al = alertesServeur(D, auj);                          // signaux à surveiller
  const prog = d.programme ? programmeDuJour(d.programme, D.seances, auj) : "";

  const texte = await gemini(`Tu es ${nomDuCoach(d)} coach santé personnel de ${d.prenom} (tutoiement, français, chaleureux, concret).
Nous sommes le ${JOURS[auj.getUTCDay()]} ${joli(auj)}. Écris son MESSAGE DU MATIN.
Ses 15 derniers jours (le dernier = aujourd'hui, souvent incomplet) :
${lignes.join("\n") || "(pas de données récentes)"}
Alertes détectées : ${al.length ? al.join(" ; ") : "aucune"}
${prog || "Pas de programme d'entraînement en cours."}
${ficheTexte(d)}
Contenu attendu, en 80 à 120 mots, sans titre :
1) sa nuit et son énergie de ce matin en une phrase avec des chiffres (compare à ses habitudes) ;
2) les alertes s'il y en a, avec douceur ;
3) la séance prévue aujourd'hui par son programme (ou une activité adaptée à sa forme s'il n'y en a pas) ; si c'est la salle de sport, tiens compte des machines
   déjà faites (pas les mêmes muscles deux jours de suite) et de son objectif en salle noté dans son profil (objectif_salle, zones_a_menager) ;
4) un objectif simple et chiffré pour la journée.
Deux ou trois emojis au maximum. Pas de diagnostic médical.`);

  await ecrire("coach_messages", { user_id: d.user.id, role: "model", texte, genre: "matin" });   // visible dans le coach + notifié
  return "matin : message rangé";
}

// =============================================================================
// E-MAIL "SYNCHRO ARRÊTÉE"
// =============================================================================
async function alerteSynchro(d: Donnees, h: number) {
  const duree = h < 48 ? `${Math.round(h)} heures` : `${Math.round(h / 24)} jours`;
  await envoyerMail(d.user.email, `📵 Ton téléphone n'a rien envoyé depuis ${duree}`, gabarit("La synchro est arrêtée", `
    <p>Santé Sync n'a envoyé aucune donnée depuis <b>${duree}</b>.</p>
    <ol><li>Ouvre <b>Santé Sync</b> sur ton téléphone et appuie sur <b>Synchroniser maintenant</b>.</li>
    <li>Si ça revient souvent : Paramètres Android &gt; Applications &gt; Santé Sync &gt; Batterie &gt; <b>Non restreinte</b>.</li>
    <li>Vérifie que ta montre est bien connectée à Samsung Health.</li></ol>`));
  return "synchro : alerte envoyée";
}

// =============================================================================
// Alertes douces (version serveur des alertes de la page)
// =============================================================================
function alertesServeur(D: Record<string, any[]>, auj: Date) {
  const A: string[] = [], j = (n: number) => iso(plus(auj, n));
  const mediane = (l: number[]) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  // Cœur au repos plus haut que d'habitude (3 derniers jours vs 4 semaines d'avant)
  const repos = (D.fc_samsung.length ? D.fc_samsung : D.bpm_jour).filter((x) => x.min > 0);
  const rec = repos.filter((x) => x.d >= j(-3) && x.d < j(0)).map((x) => x.min);
  const base = mediane(repos.filter((x) => x.d >= j(-31) && x.d < j(-3)).map((x) => x.min));
  if (rec.length >= 2 && base && moyenne(rec)! >= base + 5) A.push(`cœur au repos plus haut que d'habitude (${nf(moyenne(rec)!)} contre ${base})`);
  // Deux nuits courtes
  const nuits = D.sommeil.filter((n) => n.d >= j(-2));
  if (nuits.length >= 2 && nuits.slice(-2).every((n) => dormi(n) < 360)) A.push("deux nuits de moins de 6 h");
  // Peu de pas trois jours de suite
  const p3 = D.pas.filter((x) => x.d >= j(-3) && x.d < j(0));
  if (p3.length === 3 && p3.every((x) => x.p < 3000)) A.push("moins de 3 000 pas par jour ces 3 derniers jours");
  // Oxygène bas la nuit
  const ox = D.spo2_nuit.filter((x) => x.d >= j(-1) && x.min < 90);
  if (ox.length) A.push(`oxygène descendu à ${ox[ox.length - 1].min} % la nuit`);
  // Peau plus chaude que d'habitude
  const tBase = mediane(D.temp_nuit.filter((x) => x.d >= j(-31) && x.d < j(-1)).map((x) => x.moy));
  const tDer = D.temp_nuit.find((x) => x.d >= j(-1));
  if (tDer && tBase && tDer.moy - tBase >= 0.8) A.push(`peau plus chaude que d'habitude cette nuit (+${(tDer.moy - tBase).toFixed(1)} °C)`);
  // Énergie basse deux matins
  const en = D.energie.filter((x) => x.d >= j(-1));
  if (en.length >= 2 && en.every((x) => x.v < 50)) A.push("score d'énergie bas deux matins de suite");
  return A;
}

// =============================================================================
// Programme d'entraînement : où en est Paul ?
// Le programme est rangé par la page (catégorie "programme") sous la forme :
// { objectif, seances_sem, debut: "AAAA-MM-JJ" (un lundi), semaines: [ { seances: [ {jour, sport, duree, detail} ] } ] }
// =============================================================================
// Séances réellement faites d'un sport sur une période (comparaison souple des noms)
const memeSport = (a: string, b: string) => a.toLowerCase().includes(b.toLowerCase()) || b.toLowerCase().includes(a.toLowerCase());
// Numéro de la semaine du programme pour une date (0 = 1re semaine)
const semaineProg = (prog: any, date: Date) => Math.floor((date.getTime() - enDate(prog.debut).getTime()) / (7 * 86400000));

function programmeDuJour(prog: any, seances: any[], auj: Date) {
  const n = semaineProg(prog, auj);
  const sem = prog.semaines?.[n];
  if (!sem) return `Programme « ${prog.objectif} » ${n < 0 ? "pas encore commencé" : "terminé"}.`;
  const lundi = plus(enDate(prog.debut), n * 7);
  const prevu = (sem.seances || []).filter((s: any) => s.jour?.toLowerCase() === JOURS[auj.getUTCDay()]);
  const faites = seances.filter((s) => s.t.slice(0, 10) >= iso(lundi) && s.t.slice(0, 10) <= iso(auj));
  return `Programme « ${prog.objectif} », semaine ${n + 1}/${prog.semaines.length} : ${faites.length} séance(s) faite(s) sur ${sem.seances?.length ?? 0} prévues cette semaine. ` +
    (prevu.length ? "Prévu aujourd'hui : " + prevu.map((s: any) => `${s.heure ? s.heure + " " : ""}${s.sport} ${s.duree} min${s.fixe ? " (activité habituelle)" : ""} : ${s.detail ?? ""}${s.pourquoi ? " ; but : " + s.pourquoi : ""}`).join(" ; ") : "Rien de prévu aujourd'hui (repos ou séance libre).");
}
function avancementPeriode(prog: any, seances: any[], a: string, b: string) {
  let prevues = 0;                                            // séances prévues sur la période
  prog.semaines?.forEach((s: any, i: number) => {
    const lundi = iso(plus(enDate(prog.debut), i * 7));
    if (lundi >= iso(plus(enDate(a), -6)) && lundi <= b) prevues += s.seances?.length ?? 0;
  });
  const sports = new Set(prog.semaines?.flatMap((s: any) => (s.seances || []).map((x: any) => x.sport)) ?? []);
  const faites = seances.filter((s) => s.t.slice(0, 10) >= a && s.t.slice(0, 10) <= b &&
    [...sports].some((sp) => memeSport(s.s, sp as string))).length;
  return `objectif « ${prog.objectif} » : ${faites} séance(s) faite(s)${prevues ? ` sur ${prevues} prévue(s)` : ""}.`;
}

// Début de présentation du coach : « Léo, le » si Paul lui a donné un nom (Paramètres), sinon « le »
const nomDuCoach = (d: Donnees) => { const n = String(d.fiche?.reglages?.coach?.nom || "").trim(); return n ? `${n}, le` : "le"; };

// Fiche de Paul (page "Profil") + profil Samsung, en texte pour l'IA
function ficheTexte(d: Donnees) {
  const f = { ...(d.profil || {}), ...(d.fiche || {}) };      // ce que Paul a noté passe avant Samsung Health
  const morceaux = Object.entries(f).filter(([k, v]) => v && !["d", "planning", "reglages", "partage"].includes(k)).map(([k, v]) => `${k} : ${v}`);
  const semaine = (f.planning || []).map((a: any) => `${a.jour} ${a.heure || ""} ${a.sport} ${a.duree} min (${a.type})`);
  return (morceaux.length ? `Profil de ${d.prenom} : ` + morceaux.join(" ; ") : "") +
    (semaine.length ? "\nSa semaine type : " + semaine.join(" ; ") : "");
}

// =============================================================================
// Envoi d'un e-mail par Resend
// =============================================================================
async function envoyerMail(a: string, sujet: string, html: string) {
  const cle = Deno.env.get("RESEND_API_KEY");
  if (!cle) throw new Error("Clé RESEND_API_KEY absente des secrets Supabase");
  const r = await fetch(Deno.env.get("RESEND_URL") ?? "https://api.resend.com/emails", {   // RESEND_URL : seulement pour les tests
    method: "POST",
    headers: { Authorization: `Bearer ${cle}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: EXPEDITEUR, to: [a], subject: sujet, html }),
  });
  if (!r.ok) throw new Error(`Resend ${r.status} : ${await r.text()}`);
}
// Habillage commun des e-mails (en-tête, contenu, bouton vers la page)
const gabarit = (titre: string, contenu: string) => `<!DOCTYPE html><html><body style="margin:0;background:#f2f4f7;font-family:Arial,sans-serif;color:#1d2433">
  <div style="max-width:560px;margin:0 auto;padding:20px">
    <div style="background:#fff;border-radius:18px;padding:22px">
      <h1 style="font-size:20px;margin:0 0 10px">${titre}</h1>${contenu}
      <p style="margin-top:20px"><a href="${PAGE}" style="background:#1a9e55;color:#fff;padding:10px 16px;border-radius:999px;text-decoration:none">Ouvrir mon tableau de bord</a></p>
    </div>
    <p style="font-size:12px;color:#888;text-align:center">Envoyé automatiquement par Santé Sync. Ceci n'est pas un avis médical.</p>
  </div></body></html>`;
// Neutralise les caractères spéciaux HTML d'un texte venant de l'IA
const echapper = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

// =============================================================================
// Appel de Gemini (texte simple, sans recherche internet) avec modèles de secours
// =============================================================================
async function gemini(consigne: string): Promise<string> {
  const cle = Deno.env.get("GEMINI_API_KEY");
  if (!cle) throw new Error("Clé GEMINI_API_KEY absente");
  let derniere = "aucun modèle disponible";
  for (const modele of MODELES) {
    const r = await fetch(Deno.env.get("GEMINI_URL") ??
      `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cle },
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: consigne }] }] }),
    });
    const d = await r.json();
    if (r.ok) {
      const t = (d.candidates?.[0]?.content?.parts ?? []).filter((p: any) => !p.thought).map((p: any) => p.text ?? "").join("").trim();
      if (t) return t;
    }
    derniere = `Gemini ${r.status} (${modele}) : ${d?.error?.message ?? "réponse vide"}`;   // on essaie le modèle suivant
  }
  throw new Error(derniere);
}

// Prénom de la personne : celui noté dans Profil, sinon deviné depuis l'e-mail ("prenom.nom42@..." -> "Prenom")
function prenomDe(fiche: any, email: string) {
  const note = String(fiche?.prenom || "").trim();
  if (note) return note;
  const debut = (email || "").split("@")[0].split(/[._\-0-9]/)[0];   // partie avant le 1er point, tiret ou chiffre
  return debut ? debut[0].toUpperCase() + debut.slice(1).toLowerCase() : "l'utilisateur";
}
