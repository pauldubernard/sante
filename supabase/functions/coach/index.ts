// =============================================================================
// coach/index.ts : le "cerveau" du coach santé, qui tourne chez Supabase
// (une "Edge Function" = un petit programme lancé à chaque question).
// -----------------------------------------------------------------------------
// Pourquoi un programme côté serveur ? La clé Gemini doit rester secrète :
// si elle était dans la page web, n'importe qui pourrait la lire. Ici, elle est
// rangée dans les "secrets" Supabase (GEMINI_API_KEY) et la page ne la voit jamais.
//
// Déroulement d'une question (comme un grafcet) :
//   1) vérifier qui pose la question (jeton de connexion de la page)
//   2) si un document est joint : en extraire le texte et le ranger
//   3) relire l'historique de la discussion et tous les documents
//   4) envoyer à Gemini : consignes + tes stats + documents + historique + question,
//      avec la recherche Google activée
//   5) ranger la question et la réponse dans l'historique, puis répondre à la page
// =============================================================================

// Modèles Gemini essayés dans l'ordre : Google retire régulièrement d'anciens
// modèles, donc si le premier n'existe plus (erreur 404), on passe au suivant.
// Un modèle peut aussi refuser (erreur 429) s'il n'est pas inclus dans l'offre gratuite.
const MODELES = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemini-3-flash-preview", "gemini-3.5-flash",
  "gemini-2.5-flash-lite", "gemini-2.5-flash"];
// Adresse de l'API Gemini pour un modèle donné
// (GEMINI_URL ne sert qu'aux tests : il remplace Gemini par un faux serveur)
const adresse = (modele: string) => Deno.env.get("GEMINI_URL") ??
  `https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent`;
// Nombre de messages d'historique renvoyés à Gemini (pour qu'il se souvienne de la discussion)
const HISTORIQUE = 30;
// Taille maximale du texte des documents envoyé à chaque question (en caractères)
const MAX_DOCS = 60000;

// En-têtes "CORS" : autorisent la page GitHub Pages (autre site) à appeler ce programme
const CORS = {
  "Access-Control-Allow-Origin": "*",                                           // tout site (la sécurité vient du jeton)
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", // en-têtes acceptés
  "Access-Control-Allow-Methods": "POST, OPTIONS",                              // méthodes acceptées
};

// Petite fonction pour répondre en JSON avec les en-têtes CORS
const json = (corps: unknown, statut = 200) =>
  new Response(JSON.stringify(corps), { status: statut, headers: { ...CORS, "Content-Type": "application/json" } });

// Consignes permanentes données au coach (son "rôle")
// « Paul » est remplacé à chaque question par le prénom de la personne connectée (voir « prenom » plus bas)
const CONSIGNES = `Tu es le coach santé personnel de Paul, qui vit en France.
Tu réponds toujours en français, de façon claire, bienveillante et concrète.
Tu t'appuies D'ABORD sur ses statistiques réelles (fournies ci-dessous, issues de sa Galaxy Watch 8 et de Samsung Health) :
cite des chiffres précis, des dates et des tendances. Ensuite seulement sur des connaissances générales et la recherche internet.
Quand tu utilises internet, privilégie les sources fiables (organismes de santé, études, sites médicaux reconnus).
Tu peux analyser les documents qu'il t'envoie (analyses de sang, comptes rendus, programmes...).
Tu n'es pas médecin : pas de diagnostic. Si une donnée ou un symptôme paraît inquiétant, conseille de consulter un professionnel, sans dramatiser.
Réponds de façon concise (listes courtes, **gras** pour l'essentiel). Pas de tableau.`;

// Consignes ajoutées pendant un « appel » : la réponse sera lue à voix haute par le téléphone
const CONSIGNES_APPEL = `

## Mode appel téléphonique
Tu es en conversation orale avec Paul, comme au téléphone. Réponds comme on parle :
- 1 à 4 phrases courtes, naturelles, chaleureuses, en tutoyant ;
- AUCUNE mise en forme : pas de listes, pas de titres, pas d'astérisques, pas d'emojis, pas de liens ;
- écris les nombres et unités comme on les dit (« 62 battements par minute », « 7 heures 30 ») ;
- s'il faut beaucoup d'explications, donne l'essentiel puis propose de détailler ;
- termine souvent par une courte question pour relancer la conversation.`;

// -----------------------------------------------------------------------------
// Programme principal : appelé à chaque requête de la page
// -----------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS }); // "pré-vol" du navigateur
  try {
    // ---------- 1) Qui pose la question ? ----------
    const url = Deno.env.get("SUPABASE_URL")!;                  // adresse du projet (fournie par Supabase)
    const auth = req.headers.get("Authorization") ?? "";       // "Bearer <jeton de connexion>"
    const apikey = req.headers.get("apikey") ?? "";             // clé publique envoyée par la page
    const entetes = { apikey, Authorization: auth };            // en-têtes réutilisés pour lire/écrire la base
    const moi = await fetch(`${url}/auth/v1/user`, { headers: entetes }); // demande à Supabase qui est connecté
    if (!moi.ok) return json({ erreur: "Non connecté" }, 401);  // jeton absent ou expiré : refus
    const compte = await moi.json() as { id: string; email: string };   // identifiant et e-mail de la personne

    const cle = Deno.env.get("GEMINI_API_KEY");                // clé Gemini rangée dans les secrets
    if (!cle) return json({ erreur: "Clé GEMINI_API_KEY absente des secrets Supabase" }, 500);

    // Contenu envoyé par la page
    const { question, stats, fichier, action, objectif, seances, semaines, precisions, vocal, voix } = await req.json() as {
      question: string;                                          // texte de la question
      stats: string;                                             // résumé de tes stats calculé par la page
      fichier?: { nom: string; mime: string; data: string };    // document joint (encodé en base64), facultatif
      action?: string;                                           // "programme" = créer un programme d'entraînement
      objectif?: string; seances?: number; semaines?: number;    // réglages du programme demandé
      precisions?: string;                                       // contraintes notées par Paul (facultatif)
      vocal?: boolean;                                           // vrai pendant un « appel » : réponse courte, à lire à voix haute
      voix?: string;                                             // action "voix" : nom de la voix Google (ex. "Charon")
    };
    // Action "voix" : transforme un texte en audio avec une voix Google (lecture pendant un appel)
    if (action === "voix"){
      if (!question?.trim()) return json({ erreur: "Texte vide" }, 400);
      return json(await voixGemini(cle, question.slice(0, 1500), voix || "Charon"));   // 1500 caractères max par lecture
    }
    if (action !== "programme" && !question?.trim() && !fichier) return json({ erreur: "Question vide" }, 400);

    // Raccourcis pour lire et écrire dans la base (les règles RLS s'appliquent : seulement TES lignes)
    const lireBase = (chemin: string) =>
      fetch(`${url}/rest/v1/${chemin}`, { headers: entetes }).then((r) => r.json());
    const ecrireBase = (table: string, lignes: unknown) =>
      fetch(`${url}/rest/v1/${table}`, {
        method: "POST",
        headers: { ...entetes, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify(lignes),
      });

    // Depuis le partage entre amis, la base peut aussi montrer les lignes d'un ami :
    // on filtre donc toujours sur l'identifiant de la personne connectée
    // ---------- Fiche et programme en cours de la personne (rangés par la page dans "releves") ----------
    const fixes = await lireBase(`releves?select=categorie,donnees&user_id=eq.${compte.id}&categorie=in.(fiche,programme)`) as
      { categorie: string; donnees: any }[];
    const fiche = fixes.find((x) => x.categorie === "fiche")?.donnees;
    const programme = fixes.find((x) => x.categorie === "programme")?.donnees;
    // Chaque champ rempli devient "nom : valeur" ; la semaine type (liste) est écrite en clair
    const texteFiche = fiche ? Object.entries(fiche).filter(([k, v]) => v && !["planning", "reglages", "partage"].includes(k)).map(([k, v]) => `${k} : ${v}`).join(" ; ") +
      (fiche.planning?.length ? "\nSemaine type (activités habituelles) : " + fiche.planning.map((a: any) =>
        `${a.jour} ${a.heure || ""} ${a.sport} ${a.duree} min (${a.type})`).join(" ; ") : "") : "(non remplie)";
    const texteProg = programme ? JSON.stringify(programme) : "(aucun)";
    // Prénom noté dans Profil : remplace « Paul » dans toutes les consignes (chaque compte a son coach)
    const prenom = prenomDe(fiche, compte.email);
    const perso = (t: string) => t.replaceAll("Paul", prenom);
    // Réglages choisis par Paul (page Paramètres) : longueur, ton, recherche internet
    const rc = { longueur: "normale", ton: "bienveillant", internet: true, ...(fiche?.reglages?.coach || {}) };
    const STYLE: Record<string, string> = {
      courte: "Réponses COURTES : 3 à 5 lignes maximum, l'essentiel seulement.",
      normale: "",
      detaillee: "Réponses DÉTAILLÉES : explique en profondeur, avec les raisons et des exemples chiffrés.",
      motivant: "Ton très motivant et énergique, félicite chaque progrès.",
      bienveillant: "",
      direct: "Ton direct et franc, sans détour ni formules de politesse inutiles.",
    };
    const nom = String(fiche?.reglages?.coach?.nom || "").trim();   // nom donné au coach par Paul (Paramètres)
    const styleChoisi = [nom ? `Tu t'appelles ${nom} : c'est le nom que ${prenom} t'a donné, présente-toi ainsi si besoin.` : "",
      STYLE[rc.longueur], STYLE[rc.ton]].filter(Boolean).join(" ");

    // ---------- Action spéciale : créer un programme d'entraînement ----------
    if (action === "programme") {
      const prog = await creerProgramme(cle, { objectif: objectif || "Être en meilleure forme", seances: seances ?? 2,
        semaines: semaines || 4, stats, fiche: texteFiche, precisions: precisions || "", prenom });
      // Rangé dans "releves" (une seule ligne : catégorie "programme", clé "actuel"), remplacée si elle existe
      const r = await fetch(`${url}/rest/v1/releves?on_conflict=user_id,categorie,cle`, {
        method: "POST",
        headers: { ...entetes, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ categorie: "programme", cle: "actuel", donnees: prog }),
      });
      if (!r.ok) throw new Error(`Enregistrement du programme : ${r.status} ${await r.text()}`);
      return json({ programme: prog });
    }

    // ---------- 2) Document joint : on extrait son texte une fois pour toutes ----------
    if (fichier) {
      const extrait = await gemini(cle, {
        contents: [{
          role: "user",
          parts: [
            { inline_data: { mime_type: fichier.mime, data: fichier.data } },  // le fichier lui-même
            { text: "Retranscris fidèlement tout le contenu utile de ce document (valeurs, unités, normes, dates, conclusions), en texte simple, sans commentaire." },
          ],
        }],
      });
      await ecrireBase("coach_documents", { nom: fichier.nom, texte: extrait.texte }); // rangé pour les prochaines questions
    }

    // ---------- 3) Historique + documents ----------
    const anciens = (await lireBase(
      `coach_messages?select=role,texte,genre&order=id.desc&limit=${HISTORIQUE}`,   // les 30 derniers, du plus récent au plus ancien
    ) as { role: string; texte: string; genre: string | null }[]).reverse()        // remis dans l'ordre chronologique
      // Un message du matin est écrit par le coach sans question : on lui ajoute une "question"
      // fictive pour garder l'alternance toi / coach attendue par Gemini.
      .flatMap((m) => m.genre === "matin" ? [{ role: "user", texte: "(Message automatique du matin)" }, m] : [m]);
    const docs = await lireBase("coach_documents?select=nom,texte,cree&order=id.asc") as
      { nom: string; texte: string; cree: string }[];
    let texteDocs = docs.map((d) => `### ${d.nom} (envoyé le ${d.cree.slice(0, 10)})\n${d.texte}`).join("\n\n");
    if (texteDocs.length > MAX_DOCS) texteDocs = texteDocs.slice(-MAX_DOCS);   // garde les plus récents si trop long

    // ---------- 4) Appel de Gemini avec la recherche Google ----------
    const q = question?.trim() || `Voici le document « ${fichier!.nom} ». Analyse-le en lien avec mes statistiques.`;
    const contenus: { role: string; parts: unknown[] }[] =
      anciens.map((m) => ({ role: m.role, parts: [{ text: m.texte }] }));      // la discussion passée
    const parts: unknown[] = [{ text: q }];                                               // la nouvelle question
    if (fichier) parts.unshift({ inline_data: { mime_type: fichier.mime, data: fichier.data } }); // + le fichier
    contenus.push({ role: "user", parts });
    const rep = await gemini(cle, {
      system_instruction: {                                     // consignes + données personnelles
        parts: [{ text: perso(`${CONSIGNES}${styleChoisi ? "\n" + styleChoisi : ""}${vocal ? CONSIGNES_APPEL : ""}\n\nDate du jour : ${new Date().toISOString().slice(0, 10)}\n\n## Statistiques de Paul\n${stats}\n\n## Documents de Paul\n${texteDocs || "(aucun)"}\n\n## Fiche remplie par Paul\n${texteFiche}\n\n## Programme d'entraînement en cours (JSON)\n${texteProg}`) }],
      },
      contents: contenus,
      // Recherche internet seulement à l'écrit : à l'oral elle ralentit trop la réponse
      ...(vocal || !rc.internet ? {} : { tools: [{ google_search: {} }] }),   // recherche internet (si activée)
    });

    // ---------- 5) Historique + réponse ----------
    await ecrireBase("coach_messages", [
      // genre "appel" : ces messages viennent d'un appel vocal (affichés avec une petite étiquette)
      { role: "user", texte: q, document: fichier?.nom ?? null, genre: vocal ? "appel" : null },  // ta question
      { role: "model", texte: rep.texte, sources: rep.sources, genre: vocal ? "appel" : null },   // la réponse et ses sources
    ]);
    return json({ texte: rep.texte, sources: rep.sources });
  } catch (e) {
    return json({ erreur: String((e as Error).message ?? e) }, 500);         // toute erreur est renvoyée à la page
  }
});

// -----------------------------------------------------------------------------
// Appel de l'API Gemini ; renvoie le texte de la réponse et les liens utilisés
// -----------------------------------------------------------------------------
async function gemini(cle: string, corps: Record<string, unknown>) {
  let derniere = "aucun modèle disponible";                                  // dernière erreur rencontrée
  for (const modele of MODELES) {                                            // essaie chaque modèle
    // 1er essai avec la recherche Google ; si le modèle la refuse, 2e essai sans
    for (const avecRecherche of corps.tools ? [true, false] : [false]) {
      const essai = avecRecherche ? corps : { ...corps, tools: undefined };  // copie sans "tools" si besoin
      const r = await fetch(adresse(modele), {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": cle }, // la clé passe dans un en-tête
        body: JSON.stringify(essai),
      });
      const d = await r.json();
      if (r.ok) return lireReponse(d);                                       // succès : on s'arrête là
      derniere = `Gemini ${r.status} (${modele}) : ${d?.error?.message ?? "erreur inconnue"}`;
      if (r.status === 404) break;                                           // modèle retiré : modèle suivant
      // 429 (quota) ou autre erreur : la recherche Google peut être la partie non gratuite,
      // donc on réessaie sans elle, puis on passe au modèle suivant
      console.log(derniere);                                                 // visible dans les journaux Supabase
    }
  }
  throw new Error(derniere);
}

// Extrait le texte et les sources d'une réponse Gemini réussie
function lireReponse(d: any) {
  const cand = d.candidates?.[0];                                             // première (et seule) réponse
  const texte = (cand?.content?.parts ?? [])
    .filter((p: { thought?: boolean }) => !p.thought)                         // ignore la "réflexion" interne du modèle
    .map((p: { text?: string }) => p.text ?? "").join("").trim();
  // Liens des pages web consultées (recherche Google), sans doublon
  const vus = new Set<string>();
  const sources = (cand?.groundingMetadata?.groundingChunks ?? [])
    .map((c: { web?: { uri: string; title: string } }) => c.web)
    .filter((w: { uri: string } | undefined) => w && !vus.has(w.uri) && vus.add(w.uri))
    .map((w: { uri: string; title: string }) => ({ titre: w.title, lien: w.uri }));
  return { texte: texte || "Désolé, je n'ai pas pu répondre. Réessaie.", sources };
}

// -----------------------------------------------------------------------------
// Création d'un programme d'entraînement par Gemini, au format JSON
// -----------------------------------------------------------------------------
// Le programme commence le lundi qui vient (ou aujourd'hui si on est lundi) et
// liste, semaine par semaine, les séances prévues. La page et le message du matin
// comparent ensuite ce plan aux séances réellement faites.
const SPORTS = ["Natation", "Vélo", "Marche", "Course", "Volley", "Badminton", "Foot", "Salle de sport"];
async function creerProgramme(cle: string, p: { objectif: string; seances: number; semaines: number; stats: string; fiche: string; precisions: string; prenom: string }) {
  const auj = new Date();
  const lundi = new Date(Date.UTC(auj.getUTCFullYear(), auj.getUTCMonth(), auj.getUTCDate()));
  while (lundi.getUTCDay() !== 1) lundi.setUTCDate(lundi.getUTCDate() + 1);   // avance jusqu'au prochain lundi
  // (« Paul » est remplacé plus bas par le prénom de la personne)
  const consigne = `Tu es un préparateur physique. Crée l'EMPLOI DU TEMPS d'entraînement de Paul, semaine par semaine.
Objectif : ${p.objectif}. Durée : ${p.semaines} semaines, avec une progression (charge qui monte, semaine plus légère si utile).
Sa fiche (profil, santé, rythme de vie et SEMAINE TYPE) :
${p.fiche}
${p.precisions ? "Contraintes données par Paul : " + p.precisions : ""}
Règles :
- Chaque semaine contient d'abord TOUTES ses activités habituelles de la semaine type, au même jour et à la même heure, avec "fixe": true
  (tu ne les modifies pas, mais tu expliques leur rôle dans le "pourquoi").
- Ajoute ${p.seances} séance(s) en plus par semaine ("fixe": false), placées intelligemment : pas de séance intense la veille d'un match,
  récupération après les grosses séances, au moins un jour de repos complet.
- "sport" doit être EXACTEMENT un de : ${SPORTS.join(", ")}.
- "jour" en minuscules (lundi ... dimanche), "heure" au format HH:MM, "duree" en minutes, "intensite" parmi : facile, modérée, intense, récupération.
- "detail" : contenu précis de la séance (échauffement, exercices, séries, allure ou zone cardiaque), 30 mots max.
- "pourquoi" : explique en 1 ou 2 phrases simples pourquoi cette séance, ce jour-là, sert son objectif.
- "explication" : 3 ou 4 phrases sur la logique générale du programme.
Ses statistiques : ${p.stats.slice(0, 20000)}
Réponds UNIQUEMENT avec ce JSON :
{"titre": "...", "resume": "2 phrases", "explication": "...", "semaines": [{"theme": "...", "objectif_semaine": "1 phrase", "seances": [{"jour": "lundi", "heure": "18:00", "sport": "Natation", "duree": 45, "intensite": "modérée", "detail": "...", "pourquoi": "...", "fixe": false}]}], "conseils": ["...", "..."]}`;
  const rep = await gemini(cle, {
    contents: [{ role: "user", parts: [{ text: consigne.replaceAll("Paul", p.prenom) }] }],
    generationConfig: { responseMimeType: "application/json" },   // demande à Gemini un JSON valide
  });
  const json = JSON.parse(rep.texte.replace(/^```(json)?|```$/g, "").trim());   // enlève d'éventuels ``` autour
  return { ...json, objectif: p.objectif, seances_sem: p.seances, debut: lundi.toISOString().slice(0, 10),
    cree: new Date().toISOString() };
}

// -----------------------------------------------------------------------------
// Prénom de la personne : celui noté dans Profil, sinon deviné depuis l'e-mail
// ("prenom.nom42@..." -> "Prenom")
// -----------------------------------------------------------------------------
function prenomDe(fiche: any, email: string) {
  const note = String(fiche?.prenom || "").trim();
  if (note) return note;
  const debut = (email || "").split("@")[0].split(/[._\-0-9]/)[0];   // partie avant le 1er point, tiret ou chiffre
  return debut ? debut[0].toUpperCase() + debut.slice(1).toLowerCase() : "l'utilisateur";
}

// =====================================================================
// VOIX GOOGLE : texte -> audio (Gemini TTS). Gratuit dans la limite par jour de la clé.
// On essaie plusieurs modèles : si l'un est retiré ou au maximum, on passe au suivant.
// Renvoie { audio: base64, mime: "audio/wav" ou "audio/L16;rate=24000" }.
// =====================================================================
const MODELES_VOIX = ["gemini-3.8-flash-lite-tts", "gemini-3.8-flash-tts", "gemini-3.1-flash-tts-preview", "gemini-2.5-flash-preview-tts"];
async function voixGemini(cle: string, texte: string, voix: string) {
  let derniere = "";
  // Deux écritures du choix de voix existent selon les versions de l'API : on essaie l'une puis l'autre
  const formes = [{ prebuiltVoiceConfig: { voiceName: voix } }, { voice: voix }];
  for (const modele of MODELES_VOIX) for (const voiceConfig of formes) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modele}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": cle },
      body: JSON.stringify({
        // La consigne fixe le ton ; le texte après « : » est lu tel quel
        contents: [{ role: "user", parts: [{ text: `Lis en français, d'un ton chaleureux et naturel de coach sportif : ${texte}` }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],                                       // on veut du son, pas du texte
          speechConfig: { voiceConfig },                                       // voix choisie
        },
      }),
    });
    const d = await r.json().catch(() => ({}));
    const morceau = d?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData)?.inlineData;
    if (r.ok && morceau?.data) return { audio: morceau.data, mime: morceau.mimeType || "audio/L16;rate=24000", modele };
    derniere = `${modele} : ${d?.error?.message ?? r.status}`;                  // on garde l'erreur et on essaie le suivant
    if (r.status === 429 || r.status === 404) break;                           // limite atteinte / modèle absent : inutile d'essayer l'autre écriture
  }
  return { erreur: "Voix Google indisponible (" + derniere.slice(0, 200) + ")" };
}
