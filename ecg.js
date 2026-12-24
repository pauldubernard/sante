// =============================================================================
// ecg.js : lecture des fichiers ECG de Samsung Health et analyse des battements
// -----------------------------------------------------------------------------
// C'est la traduction en JavaScript du script Python analyser_ecg.py.
// Tout se passe dans le navigateur : le fichier choisi n'est envoyé nulle part
// pendant l'analyse. La page enregistre ensuite le résultat dans la base privée.
//
// Chaîne de traitement (comme un capteur en automatisme) :
//   signal -> filtre 5-20 Hz -> dérivée -> carré -> moyenne glissante -> seuil
// C'est une version simplifiée de l'algorithme de Pan et Tompkins (1985).
//
// Vocabulaire :
//   - pic R : la grande pointe de chaque battement
//   - intervalle RR : le temps entre deux pics R (donc entre deux battements)
//
// ATTENTION : ces calculs décrivent le signal. Ce n'est pas un diagnostic.
// =============================================================================
const ECG = (() => {                                            // tout est rangé dans un seul objet "ECG"
  const FE = 500;                                              // points par seconde (documentation Samsung)
  const PAS = 2;                                               // on garde 1 point sur 2 pour l'affichage (250 par seconde)

  // Coefficients des filtres de Butterworth d'ordre 2, calculés une fois avec scipy.signal.butter.
  // Chaque ligne est une cellule : [b0, b1, b2, a1, a2] (deux cellules à la suite = un filtre passe-bande).
  const QRS = [[0.007820208033497188, 0.015640416066994376, 0.007820208033497188, -1.7732572279128416, 0.8176260248009183],
               [1, -2, 1, -1.9319316285575803, 0.9368667064258096]];      // 5 à 20 Hz : fait ressortir les pointes
  const PROPRE = [[0.04514066794816029, 0.09028133589632058, 0.04514066794816029, -1.319138627887857, 0.5005903642577213],
                  [1, -2, 1, -1.9911187667380432, 0.991159031285118]];    // 0,5 à 40 Hz : enlève dérive lente et bruit rapide

  // ---------- Petits outils de calcul ----------
  const somme = t => t.reduce((a, b) => a + b, 0);             // somme d'un tableau
  const moy = t => somme(t) / t.length;                        // moyenne
  // Valeur située à p % du tableau trié (p = 50 : médiane), avec interpolation entre deux valeurs
  function centile(t, p){
    const s = Float64Array.from(t).sort(), x = (s.length - 1) * p / 100, i = Math.floor(x);
    return i + 1 < s.length ? s[i] + (x - i) * (s[i + 1] - s[i]) : s[i];
  }
  const mediane = t => centile(t, 50);
  // Ressemblance entre deux courbes : corrélation de Pearson (1 = même forme)
  function correlation(a, b){
    const ma = moy(a), mb = moy(b); let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i < a.length; i++){ const x = a[i] - ma, y = b[i] - mb; ab += x * y; aa += x * x; bb += y * y; }
    return aa && bb ? ab / Math.sqrt(aa * bb) : 0;             // courbe plate : aucune ressemblance mesurable
  }

  // ---------- Filtre ----------
  // Passe le signal dans les cellules, l'une après l'autre
  function filtrer(cellules, entree){
    let x = Array.from(entree), echelle = x[0];                // echelle : règle la mémoire sur le premier point
    for (const [b0, b1, b2, a1, a2] of cellules){
      const gain = (b0 + b1 + b2) / (1 + a1 + a2);             // sortie du filtre pour une entrée constante de 1
      let z1 = (gain - b0) * echelle, z2 = (b2 - a2 * gain) * echelle;   // mémoires déjà stabilisées : pas de sursaut au départ
      x = x.map(v => {                                         // équation de récurrence, point par point
        const y = b0 * v + z1;                                 // sortie
        z1 = b1 * v - a1 * y + z2;                             // mise à jour de la mémoire 1
        z2 = b2 * v - a2 * y;                                  // mise à jour de la mémoire 2
        return y;
      });
      echelle *= gain;                                         // niveau d'entrée de la cellule suivante
    }
    return x;
  }
  // Filtrage à l'aller puis au retour : les retards s'annulent, les pointes ne bougent pas dans le temps
  function passeBande(cellules, s){
    const n = 15, d = s.length - 1;                            // 15 points ajoutés de chaque côté contre les effets de bord
    const gauche = Array.from({length: n}, (_, i) => 2 * s[0] - s[n - i]);        // image retournée du début
    const droite = Array.from({length: n}, (_, i) => 2 * s[d] - s[d - 1 - i]);    // image retournée de la fin
    const aller = filtrer(cellules, [...gauche, ...s, ...droite]);                // premier passage
    return filtrer(cellules, aller.reverse()).reverse().slice(n, -n);             // second passage à l'envers, puis on retire les ajouts
  }

  // ---------- Recherche des battements ----------
  function trouverPics(signal){
    const qrs = passeBande(QRS, signal), n = qrs.length;
    const energie = qrs.map((v, i) => {                        // dérivée au carré : les fortes pentes ressortent
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);  // points voisins, sans sortir du tableau
      return ((qrs[b] - qrs[a]) / (b - a)) ** 2;
    });
    const L = 0.12 * FE, env = new Array(n);                   // moyenne glissante sur 120 ms (60 points)
    let s = 0;                                                 // somme des points dans la fenêtre
    for (let i = 0; i < L / 2 - 1; i++) s += energie[i];       // remplissage de départ
    for (let i = 0; i < n; i++){                               // la fenêtre avance d'un point à chaque tour
      s += energie[i + L / 2 - 1] || 0;                        // un point entre
      s -= energie[i - L / 2 - 1] || 0;                        // un point sort
      env[i] = s / L;
    }
    const seuil = 0.25 * centile(env, 95);                     // seuil : 25 % du niveau haut
    let bosses = [];                                           // sommets de l'enveloppe au-dessus du seuil
    for (let i = 1; i < n - 1; i++) if (env[i] > env[i - 1] && env[i] >= env[i + 1] && env[i] >= seuil) bosses.push(i);
    const gardees = [];                                        // au moins 350 ms entre deux battements : la plus haute bosse gagne
    for (const b of bosses.sort((x, y) => env[y] - env[x]))
      if (gardees.every(g => Math.abs(g - b) >= 0.35 * FE)) gardees.push(b);
    const demi = 0.08 * FE;                                    // on cherche la vraie pointe à 80 ms autour
    const pics = gardees.map(b => {
      let k = Math.max(0, b - demi);                           // début de la zone
      for (let i = k; i < Math.min(n, b + demi); i++) if (qrs[i] > qrs[k]) k = i;   // position du maximum
      return k;
    });
    return [...new Set(pics)].sort((a, b) => a - b);           // sans doublon, dans l'ordre du temps
  }

  // Compare chaque battement au battement type (la médiane de tous les battements)
  function comparer(propre, pics){
    const av = 0.25 * FE, ap = 0.45 * FE;                      // fenêtre : 250 ms avant le pic, 450 ms après
    const entiers = pics.filter(p => p - av >= 0 && p + ap <= propre.length);     // battements non coupés
    const morceaux = entiers.map(p => propre.slice(p - av, p + ap));
    if (!morceaux.length) throw new Error('aucun battement lisible');
    const type = morceaux[0].map((_, i) => mediane(morceaux.map(m => m[i])));     // médiane, point par point
    return {type, corr: new Map(entiers.map((p, i) => [p, correlation(morceaux[i], type)]))};
  }

  // Écarte un faux pic seulement si : forme différente ET trop tôt ET intervalle normal une fois retiré
  function ecarterParasites(propre, pics){
    const {corr} = comparer(propre, pics);
    const typique = mediane(pics.slice(1).map((p, i) => p - pics[i]));            // intervalle médian
    const bons = [pics[0]], ecartes = [];
    for (let i = 1; i < pics.length - 1; i++){
      const der = bons[bons.length - 1], total = pics[i + 1] - der;               // intervalle si on enlève ce pic
      const parasite = (corr.get(pics[i]) ?? 1) < 0.8 && pics[i] - der < 0.6 * typique && Math.abs(total - typique) < 0.2 * typique;
      (parasite ? ecartes : bons).push(pics[i]);
    }
    bons.push(pics[pics.length - 1]);
    return {bons, ecartes};
  }

  // ---------- Analyse complète d'un enregistrement ----------
  function analyser(signal){
    const propre = passeBande(PROPRE, signal);                 // courbe nettoyée
    const tous = trouverPics(signal);
    if (tous.length < 5) throw new Error('trop peu de battements lisibles');
    const {bons: pics, ecartes} = ecarterParasites(propre, tous);
    const {type, corr} = comparer(propre, pics);
    const rr = pics.slice(1).map((p, i) => (p - pics[i]) / FE * 1000);            // intervalles en ms
    const enAvance = rr.map((_, i) => i).filter(i => {         // battements arrivés nettement plus tôt que leurs voisins
      const voisins = rr.slice(Math.max(0, i - 3), i + 4); voisins.splice(Math.min(i, 3), 1);   // 3 avant, 3 après, sans lui
      return rr[i] < 0.8 * mediane(voisins);                   // moins de 80 % du rythme local
    });
    const m = moy(rr), c = [...corr.values()];
    const milli = t => t.filter((_, i) => i % PAS === 0).map(v => Math.round(v * 1000));   // millièmes entiers : fichier plus léger
    return {
      duree: signal.length / FE,                               // durée en secondes
      pics: pics.map(p => p / FE), ecartes: ecartes.map(p => p / FE),             // instants en secondes
      rr: rr.map(Math.round),                                  // intervalles en ms
      bpm: Math.round(60000 / m),                              // BPM moyen
      bpm_min: Math.round(60000 / Math.max(...rr)),            // moment le plus lent
      bpm_max: Math.round(60000 / Math.min(...rr)),            // moment le plus rapide
      sdnn: Math.round(Math.sqrt(somme(rr.map(x => (x - m) ** 2)) / (rr.length - 1))),   // écart type des intervalles, en ms
      en_avance: enAvance,                                     // liste vide si aucun
      nets: c.filter(x => x >= 0.9).length, compares: c.length,                  // battements bien lisibles / comparés
      moyen: milli(type), courbe: milli(propre),               // battement type et courbe complète
    };
  }

  // ---------- Lecture des fichiers ----------
  const estEcg = chemin => /com\.samsung\.health\.ecg\/.*\.json$/i.test(chemin);  // dossier des ECG dans l'export

  // Ouvre un zip et renvoie le texte des fichiers ECG (sans décompresser le reste)
  async function lireZip(zip){
    const lire = async (a, b) => new DataView(await zip.slice(a, b).arrayBuffer());               // lit un morceau du zip
    const base = Math.max(0, zip.size - 65557), queue = await lire(base, zip.size);              // le sommaire est annoncé à la fin
    let i = queue.byteLength - 22;
    while (i >= 0 && queue.getUint32(i, true) !== 0x06054b50) i--;                                // signature « fin du zip »
    if (i < 0) throw new Error('ce fichier zip est illisible');
    const taille = queue.getUint32(i + 12, true), debut = queue.getUint32(i + 16, true);         // taille et position du sommaire
    if (debut === 0xffffffff) throw new Error('zip trop gros : choisis plutôt les fichiers ECG');
    const som = await lire(debut, debut + taille), textes = [];
    for (let p = 0; p + 46 <= som.byteLength && som.getUint32(p, true) === 0x02014b50;){         // une entrée = un fichier
      const methode = som.getUint16(p + 10, true), comp = som.getUint32(p + 20, true), nNom = som.getUint16(p + 28, true);
      const nom = new TextDecoder().decode(new Uint8Array(som.buffer, p + 46, nNom));
      if (estEcg(nom)){
        const pos = som.getUint32(p + 42, true), tete = await lire(pos, pos + 30);               // en-tête du fichier
        const d = pos + 30 + tete.getUint16(26, true) + tete.getUint16(28, true);                // début de son contenu
        const brut = zip.slice(d, d + comp);
        textes.push(methode === 0 ? await brut.text()                                            // 0 = non compressé
          : await new Response(brut.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text());  // 8 = compressé
      }
      p += 46 + nNom + som.getUint16(p + 30, true) + som.getUint16(p + 32, true);                // entrée suivante
    }
    return textes;
  }

  // Transforme les fichiers choisis (zip, .json ou dossier entier) en liste de tracés
  async function lireFichiers(fichiers){
    const textes = [];
    for (const f of fichiers){
      if (/\.zip$/i.test(f.name)) textes.push(...await lireZip(f));
      else if (f.webkitRelativePath ? estEcg(f.webkitRelativePath) : /\.json$/i.test(f.name)) textes.push(await f.text());
    }
    return textes.map(t => { try { return JSON.parse(t).chart_values; } catch(e) { return null; } })
      .filter(v => Array.isArray(v) && v.length >= 10 * FE && v.every(Number.isFinite));         // au moins 10 s de vrais nombres
  }

  // Empreinte du tracé : le même ECG importé deux fois donne la même clé, donc pas de doublon
  async function empreinte(signal){
    const h = await crypto.subtle.digest('SHA-256', new Float64Array(signal));
    return [...new Uint8Array(h)].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');
  }

  return {analyser, lireFichiers, empreinte};                  // ce que la page peut utiliser
})();
