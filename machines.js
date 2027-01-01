// =============================================================================
// machines.js : tout ce qu'il faut savoir sur les machines de la salle de sport
// -----------------------------------------------------------------------------
// Ce fichier ne touche ni à la page ni à la base : il contient
//   1) les MUSCLES et les objectifs possibles ;
//   2) le CATALOGUE des exercices (nom, muscles, conseil de placement, dessin) ;
//   3) le DESSIN d'un exercice : un bonhomme articulé + la machine, en SVG ;
//   4) le DESSIN du corps humain (avant et arrière) avec les muscles en rouge ;
//   5) la RÈGLE qui calcule la charge conseillée pour la prochaine séance.
// La page (index.html) s'en sert avec MUSCU.dessin(...), MUSCU.conseil(...), etc.
//
// Une série s'écrit {r: répétitions, k: kilos, m: 1 si c'est une série « Max »}
// ou, pour le cardio, {d: secondes, v: rythme, q: distance, p: pente, n: niveau} ; pour le gainage {d: secondes, k: kilos}
// Une fiche de séance s'écrit {t: 'AAAA-MM-JJ HH:MM', ex: exercice, s: [séries], f: ressenti}
// =============================================================================
const MUSCU = (() => {                                          // tout est rangé dans un seul objet "MUSCU"

  // ===========================================================================
  // 1) MUSCLES, GROUPES ET OBJECTIFS
  // ===========================================================================
  const MUSCLES = {                                            // identifiant -> nom affiché
    pectoraux: 'Pectoraux', epaules_av: 'Avant des épaules', epaules_lat: 'Côté des épaules', epaules_arr: 'Arrière des épaules',
    biceps: 'Biceps', triceps: 'Triceps', avant_bras: 'Avant-bras', abdos: 'Abdominaux', obliques: 'Obliques (côtés du ventre)',
    trapezes: 'Trapèzes (haut du dos)', dorsaux: 'Dorsaux (grands muscles du dos)', lombaires: 'Lombaires (bas du dos)',
    fessiers: 'Fessiers', moyen_fessier: 'Moyen fessier (côté de la hanche)', quadriceps: 'Quadriceps (avant de la cuisse)',
    adducteurs: 'Adducteurs (intérieur de la cuisse)', ischios: 'Ischio-jambiers (arrière de la cuisse)', mollets: 'Mollets'};
  const GROUPES = ['Jambes', 'Dos', 'Pectoraux', 'Épaules', 'Bras', 'Abdos', 'Cardio'];          // boutons de tri de la liste
  const TYPES = {m: 'Machine', p: 'Poulie', h: 'Haltères', b: 'Barre', c: 'Poids du corps', r: 'Cardio', k: 'Accessoire'};
  const ZONES = {epaules: 'Épaules', coudes: 'Coudes', poignets: 'Poignets', dos: 'Dos', hanches: 'Hanches', genoux: 'Genoux', chevilles: 'Chevilles'};
  // Objectif choisi dans Paramètres -> fourchette de répétitions [bas, haut], nombre de séries, repos entre deux séries
  const OBJECTIFS = {
    muscle:    {nom: 'Prendre du muscle',      bas: 8,  haut: 12, series: 3, repos: '1 min 30 à 2 min'},
    force:     {nom: 'Gagner en force',        bas: 4,  haut: 6,  series: 4, repos: '2 à 3 min'},
    endurance: {nom: 'Endurance musculaire',   bas: 15, haut: 25, series: 3, repos: '45 s à 1 min'},
    forme:     {nom: 'Rester en forme',        bas: 10, haut: 15, series: 2, repos: '1 min à 1 min 30'}};
  const RESSENTIS = {f: 'Facile', b: 'Bien', d: 'Trop dur'};    // les trois boutons à toucher après l'exercice

  // ===========================================================================
  // 3) DESSIN D'UN EXERCICE (placé avant le catalogue, qui s'en sert)
  // ---------------------------------------------------------------------------
  // Le bonhomme est un petit robot : des segments de longueur FIXE reliés par des articulations.
  // Une pose dit où sont le bassin, le buste, la main et le pied ; le coude et le genou sont
  // calculés par « cinématique inverse » (comme pour un bras de robot à 2 axes, théorème d'Al-Kashi).
  // Chaque exercice a une pose de départ (a) et une pose d'arrivée (b) : on passe de l'une à l'autre
  // en mélangeant les deux (0 = départ, 1 = arrivée), ce qui donne l'animation.
  //
  // Une pose : h bassin [x,y] ; t angle du buste (-90 = droit)
  //   (ab2, jb2 : angles de l'autre bras et de l'autre jambe, pour courir ou pédaler)
  //   bras  : m main [x,y]  | ms main par rapport à l'épaule | mt main collée au buste [le long, devant] | ab angles [bras, avant-bras]
  //   jambe : p pied [x,y]  | jb angles [cuisse, tibia] ; p2 ou jb2 = l'autre jambe ; m2 = l'autre main ; pa angle du pied
  // De face (face: 1) : ys hauteur des épaules, yh hauteur du bassin, le côté gauche est le miroir du droit.
  // Repère SVG : x vers la droite, y vers le BAS, dessin de 200 × 160, sol à y = 150.
  // ===========================================================================
  const RAD = Math.PI / 180;                                   // degrés -> radians
  const L = {buste: 44, bras: 22, avant: 22, cuisse: 32, tibia: 32};   // longueurs des segments
  const pt = (o, ang, d) => [o[0] + d * Math.cos(ang * RAD), o[1] + d * Math.sin(ang * RAD)];   // point à la distance d dans la direction ang

  // Cinématique inverse à 2 segments : de A vers la cible B, longueurs l1 et l2, sens = côté où plie l'articulation
  function plier(A, B, l1, l2, sens){
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const d = Math.min(l1 + l2 - .01, Math.max(Math.abs(l1 - l2) + .01, Math.hypot(dx, dy)));   // distance, limitée à ce que le membre peut atteindre
    const base = Math.atan2(dy, dx) / RAD;                     // direction de la cible
    const coin = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)) / RAD;   // Al-Kashi : angle entre le 1er segment et la cible
    const J = pt(A, base + sens * coin, l1);                   // articulation (coude ou genou)
    return [J, pt(A, base, d)];                                // et extrémité (main ou pied)
  }
  // Mélange deux poses : x = 0 -> a, x = 1 -> b (nombres et tableaux de nombres)
  const melange = (a, b, x) => {
    if (typeof a === 'number') return a + ((b ?? a) - a) * x;
    if (Array.isArray(a)) return a.map((v, i) => melange(v, b?.[i], x));
    return Object.fromEntries(Object.keys(a).map(k => [k, melange(a[k], b?.[k], x)]));
  };
  // Calcule toutes les articulations d'une pose : H bassin, S épaule, T tête, E coude, M main, K genou, P pied
  function squelette(q, face){
    const J = {q};
    const la = q.la || [L.bras, L.avant], lj = q.lj || [L.cuisse, L.tibia];   // longueurs (raccourcies par la perspective, de face)
    if (face){
      J.H = [100 + (q.wh ?? 8), q.yh]; J.S = [100 + (q.ws ?? 15), q.ys]; J.T = [100, q.ys - 17];   // côté droit ; l'autre est le miroir
    } else {
      J.H = q.h; J.S = pt(q.h, q.t, L.buste); J.T = pt(J.S, q.t + (q.n || 0), 16);
    }
    const u = face ? [0, -1] : [Math.cos(q.t * RAD), Math.sin(q.t * RAD)];   // direction du buste ; « devant » = u tourné d'un quart de tour
    const main = q.m || (q.ms && [J.S[0] + q.ms[0], J.S[1] + q.ms[1]]) ||
      (q.mt && [J.S[0] - u[0] * q.mt[0] - u[1] * q.mt[1], J.S[1] - u[1] * q.mt[0] + u[0] * q.mt[1]]);
    if (main) [J.E, J.M] = plier(J.S, main, la[0], la[1], q.e ?? 1);
    else { J.E = pt(J.S, q.ab[0], la[0]); J.M = pt(J.E, q.ab[1], la[1]); }
    if (q.m2) [J.E2, J.M2] = plier(J.S, q.m2, la[0], la[1], q.e2 ?? 1);
    if (q.p) [J.K, J.P] = plier(J.H, q.p, lj[0], lj[1], q.k ?? -1);
    else { J.K = pt(J.H, q.jb[0], lj[0]); J.P = pt(J.K, q.jb[1], lj[1]); }
    if (!q.m2 && q.ab2){ J.E2 = pt(J.S, q.ab2[0], la[0]); J.M2 = pt(J.E2, q.ab2[1], la[1]); }   // autre bras donné par ses angles
    if (q.p2) [J.K2, J.P2] = plier(J.H, q.p2, lj[0], lj[1], q.k ?? -1);
    else if (q.jb2){ J.K2 = pt(J.H, q.jb2[0], lj[0]); J.P2 = pt(J.K2, q.jb2[1], lj[1]); }   // autre jambe donnée par ses angles
    return J;
  }

  // ---------- Pièces de la machine (chaque fonction renvoie un bout de SVG) ----------
  const n1 = v => Math.round(v * 10) / 10;                     // 1 chiffre après la virgule : SVG plus léger
  const trait = (a, b, ep, cl) => `<line x1="${n1(a[0])}" y1="${n1(a[1])}" x2="${n1(b[0])}" y2="${n1(b[1])}" stroke-width="${ep}" class="${cl}"/>`;
  const fer = (x1, y1, x2, y2, ep = 4) => trait([x1, y1], [x2, y2], ep, 'm-fer');            // montant métallique
  const cable = (a, b) => trait(a, b, 1.6, 'm-cable');                                      // câble
  const mousse = (x, y, l, e = 8, ang = 0) => `<rect x="${n1(x - l / 2)}" y="${n1(y - e / 2)}" width="${l}" height="${e}" rx="${Math.min(e, l) / 2.6}" class="m-mousse" transform="rotate(${ang} ${n1(x)} ${n1(y)})"/>`;   // siège, dossier
  const rond = (p, r = 5, cl = 'm-mousse') => `<circle cx="${n1(p[0])}" cy="${n1(p[1])}" r="${r}" class="${cl}"/>`;   // boudin en mousse
  const poulie = (x, y) => rond([x, y], 5, 'm-fer-p') + rond([x, y], 1.8, 'm-trou');         // roue de poulie
  const disque = (p, r = 14) => rond(p, r, 'm-poids') + rond(p, r * .55, 'm-poids2') + rond(p, 2.4, 'm-trou');   // disque de fonte vu de côté
  // Haltère vu de profil, tourné de ang degrés
  const haltere = (p, ang = 0) => `<g transform="translate(${n1(p[0])} ${n1(p[1])}) rotate(${n1(ang)})"><rect x="-9" y="-1.6" width="18" height="3.2" class="m-fer-p"/>` +
    `<rect x="-12" y="-6" width="5.5" height="12" rx="1.6" class="m-poids"/><rect x="6.5" y="-6" width="5.5" height="12" rx="1.6" class="m-poids"/></g>`;
  // Pile de poids : colonne de plaques ; les 3 du haut montent de « leve » pixels pendant l'effort
  const pile = (x, levee = 0, leve = Math.min(48, Math.max(0, levee))) => fer(x - 10, 44, x - 10, 150, 2.5) + fer(x + 10, 44, x + 10, 150, 2.5) + fer(x - 11, 44, x + 11, 44, 3) +
    [0, 1, 2, 3, 4, 5, 6, 7].map(i => `<rect x="${x - 9}" y="${n1(100 + i * 6 - (i < 3 ? leve : 0))}" width="18" height="5" rx="1" class="m-poids"/>`).join('') +
    cable([x, 44], [x, 100 - leve]);

  // ---------- Assemblage : machine derrière, bonhomme, machine devant ----------
  // chaud : quels segments sont colorés en rouge, d'après les muscles principaux de l'exercice
  const SEG = {quadriceps: 'cuisse', ischios: 'cuisse', adducteurs: 'cuisse', mollets: 'tibia', biceps: 'bras', triceps: 'bras', avant_bras: 'avant',
    pectoraux: 'haut', dorsaux: 'haut', trapezes: 'haut', abdos: 'ventre', obliques: 'ventre', lombaires: 'ventre',
    epaules_av: 'epaule', epaules_lat: 'epaule', epaules_arr: 'epaule', fessiers: 'fesse', moyen_fessier: 'fesse'};
  const AVANT = '<!--devant-->';                               // sépare les pièces derrière / devant le bonhomme
  function scene(ex, x){
    const d = ex.dessin, J = squelette(melange(d.a, d.b, x), d.face);
    const [derriere, devant = ''] = d.f(J, x).split(AVANT);
    const chaud = new Set(ex.p.map(m => SEG[m]));
    const c = s => 'm-corps' + (chaud.has(s) ? ' m-chaud' : '');    // classe CSS d'un segment
    const milieu = (A, B, k) => [A[0] + (B[0] - A[0]) * k, A[1] + (B[1] - A[1]) * k];
    let corps = '';
    if (d.face){
      const mir = p => [200 - p[0], p[1]];                     // miroir gauche / droite
      const cote = f => {                                      // dessine un côté (f = identité ou miroir)
        const [H, S, E, M, K, P] = [J.H, J.S, J.E, J.M, J.K, J.P].map(f);
        return trait(H, K, 13, c('cuisse')) + trait(K, P, 10, c('tibia')) + trait(P, [P[0] + Math.sign(P[0] - 100) * 3, P[1] + 3], 8, 'm-corps') +
          `<g class="m-bras">` + trait(S, E, 9, c('bras')) + trait(E, M, 8, c('avant')) + rond(M, 4.6, 'm-corps-p') + (chaud.has('epaule') ? rond(S, 6.5, 'm-chaud-p') : '') + `</g>`;
      };
      const fesses = chaud.has('fesse') ? rond([J.H[0] + 3, J.H[1] - 3], 7, 'm-chaud-p') + rond([197 - J.H[0], J.H[1] - 3], 7, 'm-chaud-p') : '';   // hanches en rouge
      const w = J.S[0] - 100, b = J.H[0] - 100, ym = (J.S[1] + J.H[1]) / 2 + 3;   // demi-largeurs et taille
      const bloc = (y1, w1, y2, w2, cl) => `<path d="M${n1(100 - w1)} ${n1(y1)}L${n1(100 + w1)} ${n1(y1)}L${n1(100 + w2)} ${n1(y2)}L${n1(100 - w2)} ${n1(y2)}Z" stroke-width="7" class="${cl}"/>`;
      corps = trait([100, J.S[1]], [100, J.S[1] - 9], 8, 'm-corps') + rond(J.T, 9, 'm-corps-p') +
        bloc(J.S[1] + 1, w - 2, J.H[1], b, c('ventre') + ' m-plein') + bloc(J.S[1] + 1, w - 2, ym, (w + b) / 2 - 2, c('haut') + ' m-plein') +
        cote(p => p) + cote(mir) + fesses;
    } else {
      const pied = (P, a) => trait(P, pt(P, a, 10), 7, 'm-corps');   // petit trait de la cheville aux orteils
      if (J.P2) corps += `<g class="m-loin">` + trait(J.H, J.K2, 13, 'm-corps') + trait(J.K2, J.P2, 10, 'm-corps') + pied(J.P2, J.q.pa2 ?? 0) + '</g>';
      if (J.M2) corps += `<g class="m-loin">` + trait(J.S, J.E2, 9, 'm-corps') + trait(J.E2, J.M2, 8, 'm-corps') + '</g>';
      corps += trait(J.S, J.T, 7, 'm-corps') + rond(J.T, 9, 'm-corps-p') +
        trait(J.H, milieu(J.H, J.S, .5), 16, c('ventre')) + trait(milieu(J.H, J.S, .5), J.S, 17, c('haut')) +
        trait(J.H, J.K, 14, c('cuisse')) + trait(J.K, J.P, 10, c('tibia')) + pied(J.P, J.q.pa ?? 0) +
        (chaud.has('fesse') ? rond(J.H, 9, 'm-chaud-p') : '') +
        `<g class="m-bras">` + trait(J.S, J.E, 9, c('bras')) + trait(J.E, J.M, 8, c('avant')) + rond(J.M, 4.6, 'm-corps-p') + (chaud.has('epaule') ? rond(J.S, 7, 'm-chaud-p') : '') + '</g>';
    }
    return `<line x1="10" x2="190" y1="153" y2="153" stroke-width="2" class="m-sol"/>` + derriere + corps + devant;
  }
  // SVG complet ; x = moment du mouvement (0 départ, 1 arrivée)
  const dessin = (ex, x = ex.dessin.v ?? .75) => `<svg viewBox="0 0 200 160" class="m-dessin" role="img" aria-label="${ex.nom}">${scene(ex, x)}</svg>`;

  // ---------- Morceaux de poses réutilisés ----------
  const ASSIS = {yh: 112, ys: 72, lj: [13, 30], jb: [55, 90]};   // assis de face (cuisses raccourcies : elles viennent vers nous)
  const DEBOUT = {yh: 88, ys: 46, jb: [86, 90], lj: [30, 30]};    // debout de face
  const LEVE = {h: [84, 85], t: -90, p: [84, 147]};              // debout de profil
  const siege = (x, y, dos = -98) => mousse(x + 8, y + 12, 38, 8) + fer(x + 8, y + 14, x + 8, 150, 5) + mousse(...pt([x - 13, y], dos, 26), 52, 8, dos);   // assise + dossier
  const siegeFace = mousse(100, 122, 46, 8) + fer(100, 124, 100, 150, 6);
  const dossierFace = `<rect x="80" y="60" width="40" height="60" rx="8" class="m-mousse"/>`;
  const banc = (x1, x2, y) => mousse((x1 + x2) / 2, y, x2 - x1, 8) + fer(x1 + 12, y, x1 + 12, 150, 4) + fer(x2 - 12, y, x2 - 12, 150, 4);
  const mir = p => [200 - p[0], p[1]];                           // miroir (vue de face)

  // ===========================================================================
  // 2) CATALOGUE
  // ---------------------------------------------------------------------------
  // e(identifiant, nom, groupe, type, muscles principaux, muscles aidants, pas en kg, articulations sollicitées, placement, dessin)
  // « pas » = plus petite augmentation de charge habituelle ; aide: true = le poids AIDE (machine assistée) ;
  // plaques = charges exactes de la pile de poids, quand on les connaît
  // ===========================================================================
  const EX = {};
  const mots = t => t ? t.split(' ') : [];                       // 'a b' -> ['a', 'b']
  const e = (id, nom, g, ty, p, s, pas, z, astuce, dessin, plus = {}) => { EX[id] = {id, nom, g, ty, p: mots(p), s: mots(s), pas, z: mots(z), astuce, dessin, ...plus}; };

  // ------------------------------ JAMBES ------------------------------
  e('presse', 'Presse à cuisses', 'Jambes', 'm', 'quadriceps fessiers', 'ischios adducteurs mollets', 5, 'genoux hanches dos',
    'Pieds à largeur d\'épaules au milieu du plateau. Descends jusqu\'à 90° aux genoux, bas du dos collé, et pousse sans verrouiller les genoux.',
    {a: {h: [76, 122], t: -140, m: [72, 124], p: [106, 98], pa: -110}, b: {p: [121, 85]},
      f: J => { const q = J.P, d = [.66, .75]; return fer(70, 148, 172, 50, 5) + fer(172, 50, 172, 150, 5) + fer(40, 150, 180, 150, 4) + mousse(52, 112, 60, 9, 40) + mousse(82, 134, 26, 8, -10) +
        disque([q[0] + 28, q[1] - 18], 16) + trait([q[0] + 6 - 18 * d[0], q[1] - 5 - 18 * d[1]], [q[0] + 6 + 14 * d[0], q[1] - 5 + 14 * d[1]], 6, 'm-fer'); }});
  e('leg_extension', 'Leg extension', 'Jambes', 'm', 'quadriceps', '', 2.5, 'genoux',
    'Assis, genoux au bord du siège, boudin sur le bas du tibia. Tends les jambes, marque 1 seconde en haut, redescends lentement.',
    {a: {h: [82, 98], t: -100, m: [80, 106], jb: [2, 95], pa: 0}, b: {jb: [2, 8], pa: -80}, f: J => pile(34, (128 - J.P[1]) * .8) + siege(82, 98, -100) + trait(J.K, J.P, 3, 'm-fer') + AVANT + rond([J.P[0] + (J.P[1] > 115 ? 6 : 2), J.P[1] - 5], 5)});
  e('leg_curl_assis', 'Leg curl assis', 'Jambes', 'm', 'ischios', 'mollets', 2.5, 'genoux',
    'Assis, boudin derrière les chevilles. Ramène les talons sous le siège, puis remonte lentement.',
    {a: {h: [82, 98], t: -100, m: [80, 106], jb: [2, 12], pa: -75}, b: {jb: [2, 112], pa: 15}, f: J => pile(34, Math.max(0, J.P[1] - 104) * .8) + siege(82, 98, -100) + mousse(104, 88, 14, 7) + AVANT + rond([J.P[0] - (J.P[1] > 118 ? 7 : 0), J.P[1] + (J.P[1] > 118 ? 0 : 8)], 5)});
  e('leg_curl_couche', 'Leg curl allongé', 'Jambes', 'm', 'ischios', 'mollets', 2.5, 'genoux dos',
    'Allongé sur le ventre, genoux juste au bord du banc. Ramène les talons vers les fesses sans décoller le bassin.',
    {a: {h: [98, 98], t: 180, n: -12, m: [44, 118], e: -1, jb: [2, 2], pa: 60}, b: {jb: [2, -100], pa: -40}, f: J => banc(42, 132, 111) + pile(176, Math.max(0, 100 - J.P[1]) * .8) + trait([130, 104], J.P, 3, 'm-fer') + AVANT + rond([J.P[0] + 2, J.P[1] + (J.P[1] > 85 ? -8 : -2)], 5)});
  e('hack_squat', 'Hack squat', 'Jambes', 'm', 'quadriceps', 'fessiers ischios', 5, 'genoux hanches dos',
    'Dos plaqué au dossier, pieds légèrement en avant. Descends cuisses parallèles au plateau, remonte sans verrouiller.',
    {a: {h: [84, 118], t: -118, mt: [2, 14], p: [126, 140], pa: -20}, b: {h: [100, 84]}, f: J => fer(76, 150, 120, 30, 5) + fer(60, 150, 160, 150, 4) + mousse(...pt([J.H[0] - 11, J.H[1] - 6], -118, 22), 56, 8, -118) + disque([J.S[0] - 16, J.S[1] - 2], 13) + trait([114, 152], [146, 141], 6, 'm-fer')});
  e('smith_squat', 'Squat à la barre guidée (Smith)', 'Jambes', 'm', 'quadriceps fessiers', 'ischios lombaires', 5, 'genoux hanches dos',
    'Barre sur le haut du dos, pieds un peu en avant. Descends le dos droit, genoux dans l\'axe des pieds.',
    {a: {h: [80, 114], t: -62, ms: [5, 3], p: [98, 147]}, b: {h: [97, 84], t: -88}, f: J => fer(101, 12, 101, 150, 4) + fer(80, 150, 130, 150, 5) + fer(80, 12, 122, 12, 4) + disque([J.S[0] - 1, J.S[1] - 3], 15)});
  e('abducteurs', 'Machine abducteurs (écarter)', 'Jambes', 'm', 'moyen_fessier', 'fessiers', 2.5, 'hanches',
    'Assis, coussins à l\'extérieur des genoux. Écarte les cuisses, marque 1 seconde, reviens en freinant.',
    {face: 1, a: {...ASSIS, m: [118, 112], lj: [22, 30], jb: [78, 90]}, b: {jb: [18, 82]}, f: J => dossierFace + siegeFace + AVANT + [J.K, mir(J.K)].map((k, i) => mousse(k[0] + (i ? -9 : 9), k[1], 7, 20)).join('')});
  e('adducteurs', 'Machine adducteurs (serrer)', 'Jambes', 'm', 'adducteurs', '', 2.5, 'hanches',
    'Assis, coussins à l\'intérieur des genoux. Serre les cuisses, puis laisse revenir lentement sans à-coup.',
    {face: 1, a: {...ASSIS, m: [118, 112], lj: [22, 30], jb: [18, 82]}, b: {jb: [72, 90]}, v: .4, f: J => dossierFace + siegeFace + AVANT + [J.K, mir(J.K)].map((k, i) => mousse(k[0] + (i ? 9 : -9), k[1], 6, 20)).join('')});
  e('mollets_debout', 'Mollets debout', 'Jambes', 'm', 'mollets', '', 5, 'chevilles dos',
    'Avant du pied sur la marche, épaules sous les coussins. Descends les talons, puis monte le plus haut possible.',
    {a: {h: [92, 86], t: -90, ms: [12, -2], p: [92, 148], pa: -25}, b: {h: [94, 74], p: [94, 135], pa: 38}, f: J => fer(140, 20, 140, 150, 5) + mousse(108, 148, 24, 9) + fer(J.S[0], J.S[1] - 10, 140, J.S[1] - 10, 5) + AVANT + mousse(J.S[0], J.S[1] - 9, 20, 7) + disque([128, J.S[1] - 10], 11)});
  e('mollets_assis', 'Mollets assis', 'Jambes', 'm', 'mollets', '', 5, 'chevilles',
    'Assis, coussin sur les cuisses, avant du pied sur la marche. Monte les talons, redescends lentement.',
    {a: {h: [70, 106], t: -88, m: [98, 92], p: [108, 142], pa: -20}, b: {p: [107, 131], pa: 38}, f: J => mousse(66, 120, 40, 8) + fer(66, 122, 66, 150, 5) + mousse(122, 147, 24, 8) + fer(J.K[0] + 2, J.K[1] - 11, 150, J.K[1] - 4, 4) + AVANT + mousse(J.K[0] - 4, J.K[1] - 10, 24, 8) + disque([146, J.K[1] - 5], 13)});
  e('hip_thrust_machine', 'Hip thrust machine', 'Jambes', 'm', 'fessiers', 'ischios quadriceps', 5, 'hanches dos',
    'Haut du dos sur le coussin, ceinture sur le bassin. Pousse les hanches vers le haut et serre les fessiers 1 seconde.',
    {a: {h: [84, 126], t: -140, mt: [34, 9], n: 25, p: [126, 146]}, b: {h: [93, 95], t: -184, n: 40}, f: J => mousse(46, 108, 14, 30) + fer(46, 120, 46, 150, 5) + fer(30, 150, 170, 150, 4) + fer(156, 150, J.H[0], J.H[1] - 12, 4) + AVANT + mousse(J.H[0], J.H[1] - 11, 24, 9) + disque([156, 134], 13)});
  e('kickback', 'Machine fessiers (jambe vers l\'arrière)', 'Jambes', 'm', 'fessiers', 'ischios', 2.5, 'hanches dos',
    'Penché en avant, mains sur les poignées. Pousse le pied vers l\'arrière sans creuser le dos. Fais les deux jambes.',
    {a: {h: [92, 88], t: -52, m: [140, 76], p2: [96, 147], jb: [50, 120], pa: 30}, b: {jb: [128, 150], pa: 60}, f: J => fer(150, 60, 150, 150, 5) + fer(150, 74, 138, 74, 4) + mousse(130, 84, 9, 30, 38) + fer(80, 150, 165, 150, 4) + fer(150, 100, J.P[0] - 4, J.P[1] + 4, 3) + AVANT + mousse(J.P[0] - 3, J.P[1] + 7, 18, 6, J.q.pa)});

  // ------------------------------ DOS ------------------------------
  e('tirage_vertical', 'Tirage vertical (lat pulldown)', 'Dos', 'p', 'dorsaux', 'biceps trapezes epaules_arr', 2.5, 'epaules coudes',
    'Prise un peu plus large que les épaules, cuisses calées. Tire la barre vers le haut de la poitrine, coudes vers le bas.',
    {face: 1, a: {...ASSIS, m: [136, 36]}, b: {m: [131, 68]}, v: .45, f: J => siegeFace + fer(100, 8, 100, 14, 5) + fer(60, 8, 140, 8, 5) + poulie(100, 14) + cable([100, 18], [100, J.M[1] - 3]) + AVANT + trait(mir([J.M[0] + 10, J.M[1] + 3]), mir([J.M[0] - 4, J.M[1] - 3]), 4, 'm-fer') + trait([J.M[0] + 10, J.M[1] + 3], [J.M[0] - 4, J.M[1] - 3], 4, 'm-fer') + trait([J.M[0] - 4, J.M[1] - 3], mir([J.M[0] - 4, J.M[1] - 3]), 4, 'm-fer') + mousse(100, 114, 56, 9)});
  e('tirage_horizontal', 'Tirage horizontal (poulie basse)', 'Dos', 'p', 'dorsaux trapezes', 'biceps epaules_arr lombaires', 2.5, 'dos coudes',
    'Assis, dos droit, genoux un peu fléchis. Tire la poignée vers le nombril et serre les omoplates.',
    {a: {h: [68, 116], t: -82, m: [116, 84], p: [122, 128], pa: -80}, b: {t: -94, m: [84, 94]}, v: .8, f: J => mousse(66, 130, 60, 8) + fer(50, 130, 50, 150, 5) + fer(88, 130, 88, 150, 5) + fer(132, 108, 132, 150, 6) + pile(172, (118 - J.M[0]) * .9) + poulie(152, 100) + AVANT + cable(J.M, [148, 99]) + fer(J.M[0], J.M[1] - 6, J.M[0], J.M[1] + 6, 3.5)});
  e('rowing_machine', 'Rowing assis, pile de poids (diverging seated row)', 'Dos', 'm', 'dorsaux trapezes', 'biceps epaules_arr', 2.5, 'epaules coudes',
    'Poitrine contre le coussin. Tire les poignées vers toi, coudes vers l\'arrière, sans décoller la poitrine. Prise verticale : coudes près du corps, plutôt les dorsaux. Prise horizontale : coudes écartés, plutôt le haut du dos. Bras séparés : tire les deux ensemble, ou un bras à la fois. Le poids est le même : note-le une seule fois et, un bras à la fois, compte les répétitions d\'UN bras.',
    {a: {h: [78, 106], t: -85, m: [120, 72], p: [106, 147]}, b: {m: [92, 80]}, v: .8, f: J => mousse(78, 120, 38, 8) + fer(78, 122, 78, 150, 5) + fer(103, 88, 122, 150, 4) + mousse(100, 78, 9, 34) + pile(172, (122 - J.M[0]) * .9) + fer(150, 30, 150, 150, 4) + AVANT + trait([150, 36], [J.M[0] + 4, J.M[1]], 4, 'm-fer') + fer(J.M[0], J.M[1] - 7, J.M[0], J.M[1] + 7, 4)}, {plaques: [4.5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 52, 59, 66, 73, 79, 86, 93, 100, 107, 113]});   // charges lues sur la machine de Paul
  e('rowing_disques', 'Rowing assis, à disques (plate loaded row)', 'Dos', 'm', 'dorsaux trapezes', 'biceps epaules_arr', 2.5, 'epaules coudes',
    'Poitrine contre le coussin, réglé pour attraper les poignées bras tendus. Tire les coudes vers l\'arrière, serre les omoplates, reviens en freinant. Note le total des disques des deux côtés.',
    {a: {h: [72, 106], t: -85, m: [115, 74], p: [102, 147]}, b: {m: [87, 80]}, v: .8, f: J => { const haut = [J.M[0] + 12, J.M[1] - 10], bas = [112, 145], d = [bas[0] + (haut[0] - bas[0]) * .45 + 14, bas[1] + (haut[1] - bas[1]) * .45];   // levier : pivot au sol, poignée en haut, disques devant
      return mousse(72, 120, 40, 8) + fer(72, 122, 72, 150, 5) + fer(60, 150, 160, 150, 5) + fer(97, 90, 124, 150, 4) + mousse(94, 80, 9, 34) +
        AVANT + trait(bas, haut, 5, 'm-fer') + trait(haut, J.M, 4, 'm-fer') + trait([d[0] - 14, d[1]], d, 4, 'm-fer') + disque(d, 15); }});
  e('traction_assistee', 'Traction assistée', 'Dos', 'm', 'dorsaux', 'biceps trapezes', 5, 'epaules coudes',
    'Genoux sur le coussin. Attention : ici le poids t\'aide, donc MOINS de poids = plus difficile. Monte le menton à la barre.',
    {a: {h: [92, 104], t: -90, m: [100, 20], jb: [86, 176], pa: 176}, b: {h: [92, 80]}, v: .6, f: J => fer(130, 14, 130, 150, 5) + fer(130, 18, 96, 18, 5) + pile(166, (104 - J.H[1])) + mousse(J.K[0] - 12, J.K[1] + 10, 46, 8) + fer(J.K[0], J.K[1] + 12, 130, J.K[1] + 12, 4)}, {aide: true});
  e('pullover_poulie', 'Pull-over à la poulie (bras tendus)', 'Dos', 'p', 'dorsaux', 'triceps abdos', 2.5, 'epaules',
    'Debout, buste un peu penché, bras presque tendus. Descends la barre jusqu\'aux cuisses en gardant les bras fixes.',
    {a: {h: [74, 88], t: -72, ab: [-28, -20], p: [80, 147]}, b: {ab: [72, 62]}, f: J => pile(172, J.M[1] * .5 - 12) + fer(140, 12, 172, 12, 5) + poulie(142, 18) + cable([140, 22], J.M) + AVANT + rond(J.M, 3.4, 'm-fer-p')});
  e('lombaires_banc', 'Banc à lombaires (extension du dos)', 'Dos', 'c', 'lombaires', 'fessiers ischios', 2.5, 'dos',
    'Bassin sur le coussin, chevilles calées. Descends le buste, remonte jusqu\'à être aligné avec les jambes, sans aller plus haut.',
    {a: {h: [96, 92], t: 55, mt: [8, 12], jb: [130, 130], pa: 30}, b: {t: -48}, v: .7, f: J => fer(60, 150, 116, 150, 5) + fer(100, 150, 92, 112, 5) + mousse(92, 107, 28, 10, 130) + AVANT + rond([J.P[0] - 6, J.P[1] - 12], 5)});

  // --- Machines photographiées par Paul dans sa salle ---
  e('back_extension', 'Extension du dos assise (back extension)', 'Dos', 'm', 'lombaires', 'fessiers', 2.5, 'dos',
    'Assis, pieds calés, rouleau contre le haut du dos. Pousse le rouleau vers l\'arrière lentement, dos droit, sans à-coup, puis reviens en freinant. Commence léger.',
    {a: {h: [84, 108], t: -60, mt: [8, 15], p: [122, 140], pa: -35}, b: {t: -118}, f: J => pile(34, (104 - J.S[0]) * .9) + mousse(88, 121, 40, 8) + fer(88, 123, 88, 150, 5) + mousse(128, 146, 20, 6, -35) + fer(44, 150, 140, 150, 4) +
      trait([76, 118], [J.S[0] - 15, J.S[1] + 2], 4, 'm-fer') + AVANT + rond([J.S[0] - 15, J.S[1] + 3], 7)});

  // ------------------------------ PECTORAUX ------------------------------
  e('chest_press', 'Développé assis (chest press)', 'Pectoraux', 'm', 'pectoraux', 'triceps epaules_av', 2.5, 'epaules coudes poignets',
    'Poignées à hauteur du milieu de la poitrine, dos plaqué. Pousse sans verrouiller les coudes, reviens en freinant.',
    {a: {h: [78, 108], t: -95, m: [94, 78], p: [108, 147]}, b: {m: [115, 74]}, f: J => pile(34, (J.M[0] - 92) * .9) + siege(78, 108, -95) + fer(34, 26, 120, 26, 4) + trait([112, 26], [J.M[0] + 3, J.M[1]], 4, 'm-fer') + AVANT + fer(J.M[0] + 1, J.M[1] - 7, J.M[0] + 1, J.M[1] + 7, 4)});
  e('incline_machine', 'Développé incliné (machine)', 'Pectoraux', 'm', 'pectoraux epaules_av', 'triceps', 2.5, 'epaules coudes',
    'Dossier incliné, poignées en haut de la poitrine. Pousse vers le haut et l\'avant, épaules basses.',
    {a: {h: [84, 110], t: -122, m: [80, 70], p: [114, 147]}, b: {m: [92, 42]}, f: J => mousse(94, 122, 36, 8) + fer(94, 124, 94, 150, 5) + mousse(...pt([72, 106], -122, 26), 54, 8, -122) + fer(40, 150, 130, 150, 4) + fer(40, 150, 40, 60, 4) + trait([40, 60], [J.M[0], J.M[1] - 4], 4, 'm-fer') + disque([58, J.M[1] * .55 + 22], 13)});
  e('pec_deck', 'Pec deck (butterfly)', 'Pectoraux', 'm', 'pectoraux', 'epaules_av', 2.5, 'epaules',
    'Coudes à hauteur d\'épaules, dos collé. Rapproche les bras devant toi, serre 1 seconde, reviens sans aller trop loin derrière.',
    {face: 1, a: {...ASSIS, ab: [4, -86], la: [24, 22]}, b: {la: [-6, 22]}, v: .25, f: J => dossierFace + siegeFace + fer(60, 14, 140, 14, 5) + AVANT + [J.M, mir(J.M)].map((m, i) => trait([m[0], 14], [m[0], m[1] + 4], 3, 'm-fer') + mousse(m[0] + (i ? 7 : -7), m[1] + 14, 6, 26)).join('')});
  e('poulies_croisees', 'Poulies vis-à-vis (écarté debout)', 'Pectoraux', 'p', 'pectoraux', 'epaules_av', 2.5, 'epaules',
    'Un pas en avant, bras légèrement fléchis. Ramène les mains devant toi comme pour serrer un arbre dans tes bras.',
    {face: 1, a: {...DEBOUT, ab: [0, -14], la: [21, 20]}, b: {ab: [82, 150], la: [18, 16]}, v: .3, f: J => fer(14, 10, 14, 150, 5) + fer(186, 10, 186, 150, 5) + fer(14, 10, 186, 10, 4) + poulie(180, 22) + poulie(20, 22) + cable([180, 24], J.M) + cable([20, 24], mir(J.M)) + AVANT + [J.M, mir(J.M)].map(m => rond(m, 3.6, 'm-fer-p')).join('')});
  e('dips_assistes', 'Dips assistés', 'Pectoraux', 'm', 'pectoraux triceps', 'epaules_av', 5, 'epaules coudes',
    'Genoux sur le coussin, buste un peu penché. Ici le poids t\'aide : MOINS de poids = plus difficile. Descends coudes à 90°.',
    {a: {h: [88, 106], t: -80, m: [104, 84], jb: [84, 176], pa: 176}, b: {h: [94, 84], t: -86}, v: .5, f: J => fer(136, 20, 136, 150, 5) + pile(170, 106 - J.H[1]) + mousse(J.K[0] - 12, J.K[1] + 10, 46, 8) + fer(J.K[0], J.K[1] + 12, 136, J.K[1] + 12, 4) + AVANT + fer(92, 88, 136, 88, 5)}, {aide: true});

  // ------------------------------ ÉPAULES ------------------------------
  e('shoulder_press', 'Développé épaules (machine)', 'Épaules', 'm', 'epaules_av epaules_lat', 'triceps trapezes', 2.5, 'epaules coudes',
    'Dos plaqué, poignées à hauteur des oreilles. Pousse vers le haut sans cambrer.',
    {face: 1, a: {...ASSIS, m: [134, 62]}, b: {m: [126, 33]}, f: J => dossierFace + siegeFace + fer(52, 30, 52, 150, 5) + fer(148, 30, 148, 150, 5) + AVANT + [J.M, mir(J.M)].map((m, i) => trait([i ? 52 : 148, 96], [i ? 52 : 148, m[1]], 5, 'm-fer') + trait([i ? 52 : 148, m[1]], [m[0] + (i ? 6 : -6), m[1]], 4.5, 'm-fer')).join('')});
  e('elevation_machine', 'Élévations latérales (machine)', 'Épaules', 'm', 'epaules_lat', 'trapezes', 2.5, 'epaules',
    'Bras contre les coussins. Monte les coudes jusqu\'à hauteur d\'épaules, pas plus haut, et redescends lentement.',
    {face: 1, a: {...ASSIS, ab: [78, 60]}, b: {ab: [4, -8]}, f: J => dossierFace + siegeFace + AVANT + [[J.E, J.M], [mir(J.E), mir(J.M)]].map(([a, m], i) => mousse((a[0] + m[0]) / 2 + (J.q.ab[0] > 45 ? (i ? -7 : 7) : 0), (a[1] + m[1]) / 2 - (J.q.ab[0] > 45 ? 0 : 8), 20, 7, (i ? 180 - J.q.ab[1] : J.q.ab[1]))).join('')});
  e('oiseau_machine', 'Oiseau machine (pec deck inversé)', 'Épaules', 'm', 'epaules_arr', 'trapezes', 2.5, 'epaules',
    'Face au dossier, bras à hauteur d\'épaules. Ouvre les bras vers l\'arrière en serrant les omoplates.',
    {face: 1, a: {...ASSIS, ab: [0, 0], la: [5, 5]}, b: {ab: [2, -4], la: [22, 21]}, f: J => dossierFace + siegeFace + fer(60, 14, 140, 14, 5) + AVANT + [J.M, mir(J.M)].map(m => trait([m[0], 14], [m[0], m[1] + 8], 3.5, 'm-fer')).join('')});
  e('face_pull', 'Face pull (corde vers le visage)', 'Épaules', 'p', 'epaules_arr trapezes', 'biceps', 2.5, 'epaules',
    'Poulie à hauteur du visage. Tire la corde vers le front en écartant les mains, coudes hauts.',
    {a: {h: [70, 86], t: -92, ab: [-6, -6], la: [22, 22], p: [74, 147]}, b: {ab: [-2, -55], la: [-13, 18]}, f: J => pile(172, (112 - J.M[0]) * .9) + poulie(150, 34) + fer(150, 34, 162, 44, 4) + AVANT + cable(J.M, [146, 34])});

  // ------------------------------ BRAS ------------------------------
  e('curl_machine', 'Curl au pupitre (machine)', 'Bras', 'm', 'biceps', 'avant_bras', 2.5, 'coudes poignets',
    'Bras posés à plat sur le pupitre. Monte les avant-bras, puis redescends sans tendre brutalement les coudes.',
    {a: {h: [72, 108], t: -82, ab: [42, 38], p: [104, 147]}, b: {ab: [42, -82]}, f: J => mousse(72, 121, 34, 8) + fer(72, 123, 72, 150, 5) + mousse(98, 86, 40, 9, 42) + fer(106, 94, 118, 150, 5) + pile(170, 100 - J.M[1]) + trait(J.E, J.M, 3, 'm-fer') + AVANT + rond(J.M, 4, 'm-fer-p')});
  e('curl_poulie', 'Curl à la poulie basse', 'Bras', 'p', 'biceps', 'avant_bras', 2.5, 'coudes poignets',
    'Coudes collés au corps. Monte la barre sans balancer le buste.',
    {a: {...LEVE, ab: [88, 72]}, b: {ab: [80, -62]}, f: J => pile(172, (106 - J.M[1]) * .8) + poulie(146, 142) + cable([144, 139], J.M) + AVANT + rond(J.M, 4, 'm-fer-p')});
  e('triceps_poulie', 'Extension triceps à la poulie haute', 'Bras', 'p', 'triceps', '', 2.5, 'coudes',
    'Coudes collés au corps. Descends la barre ou la corde jusqu\'à tendre les bras, remonte à 90°.',
    {a: {...LEVE, ab: [84, -38]}, b: {ab: [84, 76]}, f: J => pile(172, J.M[1] * .6 - 25) + fer(120, 12, 172, 12, 5) + poulie(120, 18) + cable([118, 22], J.M) + AVANT + rond(J.M, 4, 'm-fer-p')});
  e('triceps_nuque', 'Extension triceps au-dessus de la tête', 'Bras', 'p', 'triceps', '', 2.5, 'coudes epaules',
    'Dos à la poulie, corde derrière la nuque. Tends les bras vers le haut, coudes serrés près de la tête.',
    {a: {h: [104, 108], t: -90, p: [134, 147], ab: [-78, 118]}, b: {ab: [-74, 282]}, f: J => mousse(106, 121, 40, 8) + fer(106, 123, 106, 150, 5) + pile(28, (82 - J.M[1]) * .7) + poulie(54, 142) + cable([56, 139], J.M) + AVANT + rond(J.M, 4, 'm-fer-p')});
  e('triceps_machine', 'Dips assis (machine triceps)', 'Bras', 'm', 'triceps', 'pectoraux epaules_av', 2.5, 'coudes epaules',
    'Assis, dos plaqué. Pousse les poignées vers le bas jusqu\'à presque tendre les bras.',
    {a: {h: [82, 108], t: -95, m: [98, 84], p: [112, 147]}, b: {m: [92, 104]}, f: J => pile(34, J.M[1] - 82) + siege(82, 108, -95) + AVANT + trait([140, 92], J.M, 4.5, 'm-fer') + fer(140, 92, 140, 150, 5)});

  // ------------------------------ ABDOS ------------------------------
  e('crunch_machine', 'Crunch machine', 'Abdos', 'm', 'abdos', 'obliques', 2.5, 'dos',
    'Enroule le buste vers les genoux en soufflant, sans tirer avec les bras. Reviens lentement.',
    {a: {h: [84, 110], t: -98, mt: [2, 15], p: [116, 146]}, b: {t: -48, n: 25}, f: J => pile(34, (J.S[0] - 76) * .8) + mousse(88, 124, 40, 8) + fer(88, 126, 88, 150, 5) + mousse(67, 88, 44, 8, -96) + AVANT + mousse(J.M[0] + 5, J.M[1], 22, 8, J.q.t)});
  e('rotation_buste', 'Rotation du buste (machine)', 'Abdos', 'm', 'obliques', 'abdos', 2.5, 'dos',
    'Bassin fixe, tourne le buste lentement d\'un côté puis reviens. Charge légère, sans à-coup. Fais les deux côtés.',
    {face: 1, a: {...ASSIS, ws: 15, m: [134, 74]}, b: {ws: 9, m: [116, 78]}, v: 0, f: J => siegeFace + mousse(100, 58, 50, 7) + AVANT + [J.M, mir(J.M)].map(m => mousse(m[0], m[1] - 4, 7, 24)).join('') + '<path d="M66 134 A38 12 0 0 0 134 134" class="m-fleche" stroke-width="3"/><path d="M127 131 L135 132 L133 141" class="m-fleche" stroke-width="3"/>'});
  e('releve_jambes', 'Relevé de jambes (chaise romaine)', 'Abdos', 'c', 'abdos', 'quadriceps obliques', 2.5, 'dos epaules',
    'Avant-bras sur les appuis, dos contre le coussin. Monte les genoux vers la poitrine, redescends sans te balancer.',
    {a: {h: [92, 84], t: -90, ab: [90, 0], jb: [90, 92], pa: 20}, b: {jb: [-12, 88]}, v: .85, f: J => fer(74, 40, 74, 150, 5) + mousse(77, 60, 8, 50) + AVANT + mousse(106, 69, 36, 7) + fer(74, 72, 120, 72, 3.5)});
  e('crunch_poulie', 'Crunch à la poulie haute', 'Abdos', 'p', 'abdos', 'obliques', 2.5, 'dos',
    'À genoux, corde près de la tête. Enroule le buste vers les cuisses, le bassin ne bouge pas.',
    {a: {h: [76, 112], t: -72, mt: [-8, 12], jb: [84, 178], pa: 178}, b: {t: -20, n: 25}, f: J => pile(172, (J.S[1] - 68) * .8) + fer(130, 12, 172, 12, 5) + poulie(130, 18) + cable([128, 22], J.M) + mousse(70, 151, 60, 5)});

  // ------------------------------ HALTÈRES ------------------------------
  e('dc_halteres', 'Développé couché haltères', 'Pectoraux', 'h', 'pectoraux', 'triceps epaules_av', 2, 'epaules coudes poignets',
    'Pieds au sol, omoplates serrées. Descends les haltères au niveau de la poitrine, pousse vers le haut. Note le poids d\'UN haltère.',
    {a: {h: [112, 100], t: 180, m: [78, 82], p: [138, 147]}, b: {m: [71, 58]}, f: J => banc(48, 128, 113) + AVANT + haltere(J.M)}, {un: true});
  e('di_halteres', 'Développé incliné haltères', 'Pectoraux', 'h', 'pectoraux epaules_av', 'triceps', 2, 'epaules coudes poignets',
    'Banc incliné à 30-45°. Pousse les haltères au-dessus du haut de la poitrine. Note le poids d\'UN haltère.',
    {a: {h: [100, 110], t: -140, m: [78, 66], p: [132, 147]}, b: {m: [72, 39]}, f: J => mousse(108, 122, 34, 8) + mousse(...pt([91, 118], -140, 28), 58, 8, -140) + fer(108, 124, 108, 150, 4) + fer(72, 104, 72, 150, 4) + AVANT + haltere(J.M)}, {un: true});
  e('ecarte_halteres', 'Écarté couché haltères (vu de dessus)', 'Pectoraux', 'h', 'pectoraux', 'epaules_av', 1, 'epaules',
    'Allongé, coudes légèrement fléchis. Ouvre les bras jusqu\'à sentir l\'étirement, referme comme pour serrer un arbre dans tes bras.',
    {face: 1, a: {yh: 92, ys: 50, jb: [70, 88], lj: [22, 26], ab: [4, -10], la: [22, 20]}, b: {la: [2, 6]}, v: .1, f: J => `<rect x="82" y="22" width="36" height="86" rx="6" class="m-mousse"/>` + AVANT + haltere(J.M, 90) + haltere(mir(J.M), 90)}, {un: true});
  e('dev_epaules_halteres', 'Développé épaules haltères', 'Épaules', 'h', 'epaules_av epaules_lat', 'triceps trapezes', 2, 'epaules coudes',
    'Assis, dos droit. Pousse les haltères au-dessus de la tête sans les cogner. Note le poids d\'UN haltère.',
    {face: 1, a: {...ASSIS, m: [136, 58]}, b: {m: [124, 33]}, f: J => dossierFace + siegeFace + AVANT + haltere(J.M) + haltere(mir(J.M))}, {un: true});
  e('elevation_halteres', 'Élévations latérales haltères', 'Épaules', 'h', 'epaules_lat', 'trapezes', 1, 'epaules',
    'Bras presque tendus. Monte les haltères jusqu\'à hauteur d\'épaules, sans élan. Note le poids d\'UN haltère.',
    {face: 1, a: {...DEBOUT, ab: [80, 84]}, b: {ab: [4, 0]}, f: J => AVANT + haltere(J.M, 90) + haltere(mir(J.M), 90)}, {un: true});
  e('shrugs', 'Haussements d\'épaules (shrugs)', 'Dos', 'h', 'trapezes', 'avant_bras', 2, 'dos',
    'Bras tendus le long du corps. Monte les épaules vers les oreilles, tiens 1 seconde, redescends.',
    {face: 1, a: {...DEBOUT, ab: [78, 86]}, b: {ys: 39, yh: 88}, f: J => AVANT + haltere(J.M, 90) + haltere(mir(J.M), 90)}, {un: true});
  e('curl_halteres', 'Curl haltères', 'Bras', 'h', 'biceps', 'avant_bras', 1, 'coudes poignets',
    'Coudes collés au corps, paumes vers le haut. Monte sans balancer. Note le poids d\'UN haltère.',
    {a: {...LEVE, ab: [90, 80]}, b: {ab: [80, -62]}, f: J => AVANT + haltere(J.M, J.q.ab[1] + 90)}, {un: true});
  e('curl_marteau', 'Curl marteau', 'Bras', 'h', 'biceps avant_bras', '', 1, 'coudes poignets',
    'Pouces vers le haut, comme si tu tenais un marteau. Coudes fixes. Note le poids d\'UN haltère.',
    {a: {...LEVE, ab: [90, 80]}, b: {ab: [80, -40]}, f: J => AVANT + haltere(J.M, J.q.ab[1] + 90) + '<path d="M128 78 q10 -14 2 -30 M124 53 L130 47 L135 54" class="m-fleche" stroke-width="3"/>'}, {un: true});
  e('rowing_haltere', 'Rowing haltère (un bras)', 'Dos', 'h', 'dorsaux', 'biceps trapezes epaules_arr', 2, 'dos coudes',
    'Une main en appui sur le banc, dos plat. Tire l\'haltère vers la hanche. Fais les deux côtés.',
    {a: {h: [70, 86], t: -14, m: [110, 117], m2: [130, 113], e2: -1, p: [72, 147], n: -10}, b: {m: [96, 90]}, f: J => banc(112, 184, 120) + AVANT + haltere(J.M)}, {un: true});
  e('fentes', 'Fentes avec haltères', 'Jambes', 'h', 'quadriceps fessiers', 'ischios adducteurs', 2, 'genoux hanches',
    'Fais un grand pas, descends le genou arrière près du sol, buste droit. Fais les deux jambes. Note le poids d\'UN haltère.',
    {a: {h: [92, 94], t: -88, ms: [1, 43], p: [120, 146], p2: [62, 141], pa2: 50}, b: {h: [92, 114]}, f: J => AVANT + haltere(J.M)}, {un: true});
  e('goblet_squat', 'Goblet squat (haltère contre la poitrine)', 'Jambes', 'h', 'quadriceps fessiers', 'adducteurs abdos', 2, 'genoux hanches',
    'Tiens un haltère vertical contre la poitrine. Descends entre les genoux, dos droit, talons au sol.',
    {a: {h: [76, 114], t: -66, mt: [8, 17], p: [94, 147]}, b: {h: [92, 85], t: -88}, v: .15, f: J => AVANT + haltere([J.M[0] + 3, J.M[1]], 90)});
  e('sdt_roumain', 'Soulevé de terre roumain', 'Jambes', 'h', 'ischios fessiers', 'lombaires', 2, 'dos hanches',
    'Jambes presque tendues, recule les fesses et penche le buste, dos plat. Remonte en serrant les fessiers. Note le poids d\'UN haltère.',
    {a: {h: [94, 85], t: -88, ms: [3, 43], p: [92, 147]}, b: {h: [76, 88], t: -18, ms: [-12, 42]}, f: J => AVANT + haltere(J.M)}, {un: true});

  // ------------------------------ BARRE ------------------------------
  e('dc_barre', 'Développé couché barre', 'Pectoraux', 'b', 'pectoraux', 'triceps epaules_av', 2.5, 'epaules coudes poignets',
    'Omoplates serrées, pieds au sol. Descends la barre au milieu de la poitrine, pousse. Demande une parade si c\'est lourd. Compte la barre (souvent 20 kg).',
    {a: {h: [112, 100], t: 180, m: [80, 84], p: [138, 147]}, b: {m: [71, 58]}, f: J => banc(48, 128, 113) + fer(54, 150, 54, 62, 4) + fer(48, 62, 58, 62, 4) + AVANT + disque(J.M, 15)});
  e('squat_barre', 'Squat barre', 'Jambes', 'b', 'quadriceps fessiers', 'ischios lombaires adducteurs', 2.5, 'genoux hanches dos',
    'Barre sur les trapèzes, dos gainé. Descends cuisses parallèles au sol, genoux dans l\'axe des pieds. Règle les sécurités. Compte la barre.',
    {a: {h: [76, 114], t: -58, ms: [6, 4], p: [94, 147]}, b: {h: [92, 85], t: -86}, v: .15, f: J => fer(150, 20, 150, 150, 5) + fer(130, 150, 170, 150, 5) + fer(150, 96, 112, 96, 3.5) + AVANT + disque([J.S[0] - 3, J.S[1] - 4], 16)});
  e('souleve_terre', 'Soulevé de terre', 'Dos', 'b', 'lombaires fessiers ischios', 'quadriceps trapezes dorsaux avant_bras', 2.5, 'dos hanches genoux',
    'Barre contre les tibias, dos plat, poitrine sortie. Pousse le sol avec les jambes, garde la barre près du corps. Apprends-le d\'abord léger avec un coach.',
    {a: {h: [72, 104], t: -32, ms: [-2, 44], p: [94, 147]}, b: {h: [92, 85], t: -90, ms: [6, 43]}, v: .1, f: J => AVANT + disque([J.M[0], Math.min(J.M[1], 135)], 16)});
  e('rowing_barre', 'Rowing barre (buste penché)', 'Dos', 'b', 'dorsaux trapezes', 'biceps lombaires epaules_arr', 2.5, 'dos coudes',
    'Buste penché, dos plat, genoux fléchis. Tire la barre vers le nombril, coudes près du corps.',
    {a: {h: [72, 92], t: -28, ms: [0, 43], p: [88, 147]}, b: {ms: [-14, 20]}, f: J => AVANT + disque(J.M, 14)});
  e('dev_militaire', 'Développé militaire barre', 'Épaules', 'b', 'epaules_av epaules_lat', 'triceps trapezes abdos', 2.5, 'epaules dos',
    'Debout, fessiers et abdos serrés. Pousse la barre au-dessus de la tête sans cambrer.',
    {a: {...LEVE, h: [98, 88], p: [98, 147], ms: [13, -4]}, b: {ms: [5, -31]}, v: 1, f: J => AVANT + disque(J.M, 12)});
  e('curl_barre', 'Curl barre', 'Bras', 'b', 'biceps', 'avant_bras', 2.5, 'coudes poignets',
    'Coudes collés au corps, dos droit. Monte la barre sans élan, redescends lentement.',
    {a: {...LEVE, ab: [90, 78]}, b: {ab: [80, -58]}, f: J => AVANT + disque(J.M, 12)});
  e('hip_thrust_barre', 'Hip thrust barre', 'Jambes', 'b', 'fessiers', 'ischios quadriceps', 5, 'hanches dos',
    'Haut du dos sur le banc, barre (avec mousse) sur le bassin. Monte les hanches et serre les fessiers 1 seconde.',
    {a: {h: [84, 126], t: -140, mt: [34, 9], n: 25, p: [126, 146]}, b: {h: [93, 95], t: -184, n: 40}, f: J => mousse(46, 109, 34, 12) + fer(36, 114, 36, 150, 4) + fer(56, 114, 56, 150, 4) + AVANT + disque([J.H[0], J.H[1] - 12], 15)});

  // ------------------------------ POIDS DU CORPS ------------------------------
  e('pompes', 'Pompes', 'Pectoraux', 'c', 'pectoraux', 'triceps epaules_av abdos', 1, 'epaules coudes poignets',
    'Corps bien droit, mains un peu plus larges que les épaules. Descends la poitrine près du sol. Mets 0 kg, ou le poids ajouté.',
    {a: {h: [92, 135], t: -7.5, m: [130, 147], jb: [172.5, 172.5], pa: 70}, b: {h: [88, 119], t: -22, jb: [158, 158]}, f: () => ''});
  e('tractions', 'Tractions', 'Dos', 'c', 'dorsaux', 'biceps trapezes', 1, 'epaules coudes',
    'Pars bras tendus, monte le menton au-dessus de la barre, coudes vers le bas. Mets 0 kg, ou le poids ajouté.',
    {face: 1, a: {yh: 98, ys: 56, m: [132, 17], jb: [92, 96], lj: [26, 24]}, b: {ys: 34, yh: 76}, v: .5, f: () => fer(30, 14, 170, 14, 5) + fer(30, 14, 30, 150, 5) + fer(170, 14, 170, 150, 5)});

  // ------------------------------ CARDIO (noté en durée et en rythme) ------------------------------
  // cardio : genre de rythme (voir RYTHMES plus bas) ; pente / niveau : réglages en plus proposés à la saisie
  const COURSE = {a: {h: [92, 82], t: -80, ab: [130, 45], ab2: [50, -45], jb: [52, 88], jb2: [112, 172], pa: 0, pa2: 60},
    b: {ab: [50, -45], ab2: [130, 45], jb: [112, 172], jb2: [52, 88], pa: 60, pa2: 0}};   // une foulée : les deux jambes échangent leur place
  e('tapis', 'Tapis de course', 'Cardio', 'r', 'quadriceps mollets ischios', 'fessiers', 1, 'genoux chevilles',
    'Commence par 3 à 5 minutes lentes. Regarde devant toi, sans tenir les barres. Accroche la clé de sécurité.',
    {...COURSE, v: .1, f: () => fer(38, 149, 166, 149, 7) + fer(166, 148, 158, 62, 5) + fer(158, 72, 134, 76, 4) + mousse(156, 60, 20, 12, -20)}, {cardio: 'vitesse', pente: true});
  e('velo', 'Vélo droit / vélo de spinning', 'Cardio', 'r', 'quadriceps', 'fessiers ischios mollets', 1, 'genoux',
    'Règle la selle à hauteur de hanche : la jambe reste un peu fléchie en bas. Garde un rythme régulier.',
    {a: {h: [76, 80], t: -58, m: [130, 72], p: [104, 136], p2: [104, 116]}, b: {p: [104, 116], p2: [104, 136]}, v: .1, f: J => fer(50, 150, 150, 150, 5) + fer(100, 126, 74, 92, 5) + fer(100, 126, 136, 78, 5) + fer(100, 126, 70, 150, 4) + fer(130, 100, 142, 150, 4) + disque([138, 126], 19) + mousse(74, 90, 24, 7) + fer(124, 76, 140, 74, 4) + trait(J.P, J.P2, 4, 'm-fer')}, {cardio: 'vitesse', niveau: true});
  e('velo_allonge', 'Vélo semi-allongé', 'Cardio', 'r', 'quadriceps', 'fessiers ischios', 1, 'genoux',
    'Dos contre le dossier, jambe presque tendue au plus loin. Doux pour le dos et les genoux.',
    {a: {h: [68, 112], t: -108, m: [82, 118], p: [124, 128], p2: [124, 108]}, b: {p: [124, 108], p2: [124, 128]}, v: .1, f: J => fer(40, 150, 160, 150, 5) + siege(68, 112, -108) + fer(124, 118, 124, 150, 5) + disque([142, 124], 17) + fer(142, 110, 142, 64, 4) + mousse(140, 62, 20, 11, -20) + trait(J.P, J.P2, 4, 'm-fer')}, {cardio: 'vitesse', niveau: true});
  e('air_bike', 'Air bike (vélo à air)', 'Cardio', 'r', 'quadriceps', 'epaules_av triceps dorsaux fessiers', 1, 'genoux epaules',
    'Pousse et tire les poignées en pédalant. Plus tu vas vite, plus ça résiste : idéal en intervalles courts.',
    {a: {h: [76, 80], t: -72, m: [120, 60], m2: [106, 64], p: [104, 136], p2: [104, 116]}, b: {m: [106, 64], m2: [120, 60], p: [104, 116], p2: [104, 136]}, v: .1, f: J => fer(50, 150, 160, 150, 5) + fer(100, 126, 74, 92, 5) + rond([142, 120], 25, 'm-fer-p') + rond([142, 120], 21, 'm-mousse') + rond([142, 120], 4, 'm-trou') + mousse(74, 90, 24, 7) + trait([118, 122], J.M2, 3.5, 'm-fer') + trait(J.P, J.P2, 4, 'm-fer') + AVANT + trait([118, 122], J.M, 4, 'm-fer')}, {cardio: 'vitesse', niveau: true});
  e('elliptique', 'Vélo elliptique', 'Cardio', 'r', 'quadriceps fessiers', 'ischios dorsaux pectoraux', 1, 'genoux',
    'Dos droit, talons posés. Pousse et tire aussi avec les bras. Sans choc pour les genoux.',
    {a: {h: [88, 82], t: -88, m: [126, 62], m2: [108, 66], p: [106, 138], p2: [72, 142]}, b: {m: [108, 66], m2: [126, 62], p: [72, 142], p2: [106, 138]}, v: .1, f: J => fer(40, 151, 170, 151, 5) + disque([154, 130], 18) + fer(140, 148, 140, 62, 5) + mousse(142, 58, 18, 11, -20) + trait([132, 128], J.M2, 3.5, 'm-fer') + fer(J.P2[0] - 8, J.P2[1] + 6, 150, 134, 3.5) + AVANT + fer(J.P[0] - 8, J.P[1] + 6, 150, 134, 4.5) + trait([132, 128], J.M, 4, 'm-fer')}, {cardio: 'vitesse', niveau: true});
  e('rameur', 'Rameur', 'Cardio', 'r', 'dorsaux quadriceps', 'fessiers ischios biceps trapezes lombaires', 1, 'dos genoux',
    'Pousse avec les jambes, puis bascule le buste, puis tire les bras vers le ventre. Reviens dans l\'ordre inverse, dos droit.',
    {a: {h: [106, 122], t: -66, m: [158, 100], p: [140, 130], pa: -50}, b: {h: [80, 122], t: -108, m: [88, 100]}, f: J => fer(36, 138, 150, 138, 5) + fer(44, 138, 44, 150, 4) + fer(150, 138, 176, 150, 5) + mousse(J.H[0], 133, 22, 6) + disque([170, 118], 20) + fer(144, 122, 152, 140, 5) + AVANT + cable(J.M, [164, 104]) + fer(J.M[0], J.M[1] - 5, J.M[0], J.M[1] + 5, 4)}, {cardio: 'rameur', niveau: true});
  e('escalier', 'Escalier (stairmaster)', 'Cardio', 'r', 'fessiers quadriceps', 'mollets ischios', 1, 'genoux chevilles',
    'Pose tout le pied sur la marche, dos droit. Effleure les barres sans t\'appuyer dessus.',
    {a: {h: [84, 74], t: -80, m: [122, 74], p: [108, 112], p2: [84, 134]}, b: {p: [84, 134], p2: [108, 112]}, v: .1, f: () => [[72, 142], [94, 120], [116, 98]].map(([x, y]) => `<rect x="${x}" y="${y}" width="${160 - x}" height="${152 - y}" rx="2" class="m-mousse"/>` + fer(x + 1, y, x + 22, y, 3.5)).join('') + fer(158, 150, 158, 52, 5) + fer(158, 68, 118, 78, 4) + mousse(156, 48, 20, 12, -20)}, {cardio: 'escalier', niveau: true});
  e('ski_erg', 'SkiErg (simulateur de ski)', 'Cardio', 'r', 'dorsaux abdos', 'triceps epaules_arr fessiers', 1, 'dos epaules',
    'Bras en haut, puis tire les poignées vers les cuisses en pliant le buste et un peu les genoux.',
    {a: {h: [84, 85], t: -86, m: [116, 14], p: [86, 147]}, b: {h: [76, 94], t: -42, m: [92, 100]}, f: J => fer(150, 10, 150, 150, 6) + fer(120, 150, 176, 150, 5) + disque([150, 34], 18) + AVANT + cable(J.M, [140, 14]) + rond(J.M, 3.6, 'm-fer-p')}, {cardio: 'rameur', niveau: true});
  e('corde', 'Corde à sauter', 'Cardio', 'k', 'mollets', 'quadriceps epaules_lat avant_bras', 1, 'chevilles genoux',
    'Petits sauts sur l\'avant du pied, coudes près du corps : ce sont les poignets qui tournent.',
    {face: 1, a: {yh: 86, ys: 44, jb: [88, 92], lj: [30, 30], ab: [70, 20]}, b: {yh: 78, ys: 36}, v: .9, f: (J, x) => { const m = J.M, y = 152 - x * 2; return AVANT + `<path d="M${n1(200 - m[0])} ${n1(m[1])}C30 ${y} 60 ${y} 100 ${y}S170 ${y} ${n1(m[0])} ${n1(m[1])}" class="m-cable" stroke-width="2"/>`; }}, {cardio: 'sauts'});

  // ------------------------------ SANS MACHINE ------------------------------
  // sec: true = l'exercice se tient ou se fait pendant un temps : on note des secondes, pas des répétitions
  const GAINAGE = {h: [97, 132], t: -10.7, jb: [169, 169], pa: 80, ab: [90, 0]};
  e('planche', 'Gainage (planche)', 'Abdos', 'c', 'abdos', 'obliques lombaires epaules_av', 1, 'dos epaules',
    'Sur les avant-bras, corps bien droit. Serre les abdos et les fessiers, ne creuse pas le dos, continue de respirer.',
    {a: GAINAGE, b: {h: [97, 130.5]}, f: () => ''}, {sec: true});
  e('planche_laterale', 'Gainage latéral', 'Abdos', 'c', 'obliques', 'abdos moyen_fessier epaules_lat', 1, 'epaules dos',
    'Sur un avant-bras, hanches hautes, corps en ligne droite. Fais les deux côtés et note le temps d\'UN côté.',
    {a: {...GAINAGE, ab2: [-90, -90]}, b: {h: [97, 130]}, f: () => ''}, {sec: true});
  e('crunch_sol', 'Crunch au sol', 'Abdos', 'c', 'abdos', '', 1, 'dos',
    'Dos au sol, genoux pliés. Décolle seulement les épaules en soufflant, sans tirer sur la nuque.',
    {a: {h: [104, 142], t: 180, mt: [-10, 9], p: [140, 147]}, b: {t: 212}, f: () => ''});
  e('crunch_velo', 'Crunch vélo (coude vers genou opposé)', 'Abdos', 'c', 'abdos obliques', 'quadriceps', 1, 'dos',
    'Rapproche un coude du genou opposé pendant que l\'autre jambe se tend. Va lentement. Compte chaque côté.',
    {a: {h: [100, 142], t: 208, mt: [-10, 9], jb: [-105, 5], jb2: [-22, -16], pa: -40, pa2: -40}, b: {jb: [-22, -16], jb2: [-105, 5]}, v: .1, f: () => ''});
  e('jambes_sol', 'Relevé de jambes au sol', 'Abdos', 'c', 'abdos', 'quadriceps', 1, 'dos',
    'Allongé, bas du dos plaqué au sol. Monte les jambes à la verticale, redescends sans toucher le sol.',
    {a: {h: [92, 142], t: 180, ab: [6, 4], jb: [-8, -6], pa: -70}, b: {jb: [-86, -86], pa: -150}, f: () => ''});
  e('roue_abdos', 'Roue abdominale', 'Abdos', 'k', 'abdos', 'dorsaux epaules_av obliques', 1, 'dos epaules',
    'À genoux, avance la roue lentement sans creuser le dos, puis reviens. Va moins loin si le dos se creuse.',
    {a: {h: [84, 110], t: -24, m: [134, 137], jb: [98, 178], pa: 178}, b: {h: [104, 119], t: -2, m: [184, 139], jb: [139, 178]}, f: J => AVANT + disque([J.M[0], 142], 9)});
  e('mountain_climbers', 'Mountain climbers', 'Cardio', 'c', 'abdos quadriceps', 'epaules_av obliques', 1, 'poignets epaules',
    'En position de pompe, ramène un genou vers la poitrine puis l\'autre, comme en courant. Bassin bas.',
    {a: {h: [88, 119], t: -22, m: [130, 147], jb: [158, 158], jb2: [18, 158], pa: 70, pa2: 70}, b: {jb: [18, 158], jb2: [158, 158]}, v: .1, f: () => ''}, {sec: true});
  e('superman', 'Superman (dos au sol)', 'Dos', 'c', 'lombaires', 'fessiers trapezes', 1, 'dos',
    'Allongé sur le ventre, décolle doucement les bras et les jambes, tiens 2 secondes, repose.',
    {a: {h: [104, 143], t: 180, ab: [180, 180], jb: [0, 0], pa: 20}, b: {t: 194, ab: [200, 200], jb: [-12, -14], pa: 0}, f: () => ''});
  e('squat_pdc', 'Squat sans poids', 'Jambes', 'c', 'quadriceps fessiers', 'ischios adducteurs', 1, 'genoux hanches',
    'Pieds à largeur d\'épaules, bras devant. Descends comme pour t\'asseoir, talons au sol, dos droit.',
    {a: {h: [76, 114], t: -62, ms: [43, 0], p: [94, 147]}, b: {h: [92, 85], t: -88}, v: .15, f: () => ''});
  e('fentes_bulgares', 'Fentes bulgares (pied sur le banc)', 'Jambes', 'h', 'quadriceps fessiers', 'ischios adducteurs', 2, 'genoux hanches',
    'Pied arrière sur le banc. Descends droit vers le bas, genou avant dans l\'axe du pied. Fais les deux jambes. Note le poids d\'UN haltère.',
    {a: {h: [96, 94], t: -84, ms: [1, 43], p: [116, 147], p2: [54, 114], pa2: 150}, b: {h: [92, 112]}, v: .6, f: J => banc(20, 66, 126) + AVANT + haltere(J.M)}, {un: true});
  e('step_up', 'Montée sur banc (step-up)', 'Jambes', 'h', 'quadriceps fessiers', 'ischios mollets', 2, 'genoux',
    'Pose tout le pied sur le banc et monte en poussant dessus, sans élan avec l\'autre jambe. Note le poids d\'UN haltère.',
    {a: {h: [80, 88], t: -78, ms: [1, 43], p: [112, 129], p2: [76, 147]}, b: {h: [108, 70], t: -88, p2: [98, 129]}, v: .35, f: J => banc(92, 150, 139) + AVANT + haltere(J.M)}, {un: true});
  e('pont_fessier', 'Pont fessier au sol', 'Jambes', 'c', 'fessiers', 'ischios lombaires', 2.5, 'dos',
    'Dos au sol, talons près des fesses. Monte le bassin, serre les fessiers 2 secondes, redescends.',
    {a: {h: [96, 142], t: 180, n: 0, m: [90, 146], e: -1, p: [128, 147]}, b: {h: [90, 121], t: 149.5, n: 30}, f: () => ''});
  e('chaise', 'Chaise contre le mur', 'Jambes', 'c', 'quadriceps', 'fessiers', 1, 'genoux',
    'Dos contre le mur, cuisses à l\'horizontale, genoux au-dessus des chevilles. Tiens la position.',
    {a: {h: [74, 114], t: -90, m: [98, 104], jb: [0, 90]}, b: {h: [74, 113]}, f: () => fer(60, 20, 60, 150, 6)}, {sec: true});
  e('dips_banc', 'Dips sur banc', 'Bras', 'c', 'triceps', 'pectoraux epaules_av', 1, 'epaules coudes poignets',
    'Mains sur le bord du banc, dos près du banc. Descends jusqu\'à 90° aux coudes, remonte.',
    {a: {h: [92, 124], t: -92, m: [80, 103], p: [138, 147], pa: -40}, b: {h: [92, 104]}, v: .3, f: () => banc(30, 86, 112)});
  e('dips_barres', 'Dips aux barres parallèles', 'Pectoraux', 'c', 'pectoraux triceps', 'epaules_av', 1, 'epaules coudes',
    'Bras tendus, buste un peu penché. Descends jusqu\'à 90° aux coudes, remonte. Mets 0 kg, ou le poids ajouté.',
    {a: {h: [88, 106], t: -80, m: [104, 84], jb: [84, 168], pa: 176}, b: {h: [94, 84], t: -86}, v: .5, f: () => fer(150, 88, 150, 150, 5) + AVANT + fer(84, 88, 152, 88, 5)});
  e('kb_swing', 'Balancé de kettlebell (swing)', 'Jambes', 'k', 'fessiers ischios', 'lombaires epaules_av abdos', 4, 'dos hanches',
    'Recule les fesses, dos plat, puis tends les hanches d\'un coup : la kettlebell monte à hauteur d\'épaules sans tirer avec les bras.',
    {a: {h: [74, 92], t: -28, ab: [122, 128], p: [92, 147]}, b: {h: [92, 85], t: -90, ab: [2, 2]}, f: J => AVANT + disque(pt(J.M, J.q.ab[1], 9), 8)});
  e('marche_fermier', 'Marche du fermier', 'Bras', 'h', 'avant_bras trapezes', 'abdos quadriceps epaules_lat', 2, 'dos poignets',
    'Un haltère lourd dans chaque main, marche droit, épaules basses, abdos serrés. Note le poids d\'UN haltère.',
    {a: {h: [92, 84], t: -90, ms: [2, 43], jb: [68, 84], jb2: [106, 128], pa2: 35}, b: {jb: [106, 128], jb2: [68, 84], pa: 35, pa2: 0}, v: .1, f: J => AVANT + haltere(J.M)}, {sec: true, un: true});
  e('elevation_frontale', 'Élévations frontales haltères', 'Épaules', 'h', 'epaules_av', 'epaules_lat pectoraux', 1, 'epaules',
    'Bras presque tendus. Monte les haltères devant toi jusqu\'à hauteur d\'épaules, sans élan. Note le poids d\'UN haltère.',
    {a: {...LEVE, ab: [84, 86]}, b: {ab: [2, -2]}, f: J => AVANT + haltere(J.M, J.q.ab[1] + 90)}, {un: true});
  e('oiseau_halteres', 'Oiseau haltères (buste penché)', 'Épaules', 'h', 'epaules_arr', 'trapezes', 1, 'epaules dos',
    'Buste penché, dos plat. Ouvre les bras sur les côtés, coudes un peu fléchis, serre les omoplates. Note le poids d\'UN haltère.',
    {a: {h: [72, 90], t: -20, ab: [90, 90], la: [22, 22], p: [86, 147]}, b: {la: [7, 6]}, v: .35, f: J => AVANT + haltere(J.M, 90)}, {un: true});
  e('triceps_haltere', 'Extension triceps haltère (nuque)', 'Bras', 'h', 'triceps', '', 1, 'coudes epaules',
    'Un haltère tenu à deux mains derrière la nuque. Tends les bras vers le haut, coudes serrés.',
    {a: {h: [92, 108], t: -90, p: [122, 147], ab: [-78, 118]}, b: {ab: [-74, 282]}, f: J => mousse(94, 121, 40, 8) + fer(94, 123, 94, 150, 5) + AVANT + haltere(J.M, J.q.ab[1])});
  e('triceps_kickback', 'Kickback triceps haltère', 'Bras', 'h', 'triceps', 'epaules_arr', 1, 'coudes',
    'Buste penché, bras collé au corps. Tends l\'avant-bras vers l\'arrière sans bouger le coude. Fais les deux bras.',
    {a: {h: [76, 88], t: -14, ab: [172, 82], m2: [136, 114], e2: -1, p: [78, 147]}, b: {ab: [172, 170]}, f: J => banc(118, 186, 121) + AVANT + haltere(J.M, J.q.ab[1] + 90)}, {un: true});
  e('burpees', 'Burpees', 'Cardio', 'c', 'quadriceps pectoraux', 'abdos triceps epaules_av fessiers', 1, 'poignets genoux dos',
    'Mains au sol, jambes en arrière en position de pompe, reviens accroupi, puis saute bras en l\'air. Garde un rythme régulier.',
    {a: {h: [88, 119], t: -22, ab: [88, 88], la: [22, 22], jb: [158, 158], pa: 70}, b: {h: [98, 82], t: -90, ab: [-70, -84], la: [20, 15], jb: [88, 94], pa: 30}, v: .05, f: () => ''});
  e('jumping_jacks', 'Jumping jacks', 'Cardio', 'c', 'mollets', 'epaules_lat quadriceps moyen_fessier', 1, 'chevilles genoux',
    'Saute en écartant les jambes et en levant les bras, puis reviens. Réceptions souples.',
    {face: 1, a: {...DEBOUT, ab: [82, 86]}, b: {ab: [-48, -62], jb: [62, 68], yh: 90, ys: 48}, v: .85, f: () => ''}, {sec: true});
  e('battle_rope', 'Battle rope (cordes ondulatoires)', 'Cardio', 'k', 'epaules_av', 'biceps avant_bras abdos dorsaux', 1, 'epaules dos',
    'Genoux fléchis, dos droit. Fais des vagues rapides avec les bras, sans arrêter de respirer.',
    {a: {h: [70, 96], t: -66, m: [122, 78], m2: [116, 108], e2: 1, p: [84, 147]}, b: {m: [116, 108], m2: [122, 78]}, v: .1, f: J => { const c = M => `<path d="M${n1(M[0])} ${n1(M[1])}Q${n1(M[0] + 18)} ${n1(230 - M[1] - 8)} 156 138T192 146" class="m-cable" stroke-width="4"/>`; return c(J.M2) + AVANT + c(J.M); }}, {sec: true});

  // ------------------------------ AUTRES EXERCICES AVEC POIDS LIBRES ------------------------------
  e('di_barre', 'Développé incliné barre', 'Pectoraux', 'b', 'pectoraux epaules_av', 'triceps', 2.5, 'epaules coudes poignets',
    'Banc incliné à 30-45°. Descends la barre en haut de la poitrine, pousse à la verticale. Compte la barre (souvent 20 kg).',
    {a: {h: [100, 110], t: -140, m: [80, 68], p: [132, 147]}, b: {m: [72, 40]}, f: J => mousse(108, 122, 34, 8) + mousse(...pt([91, 118], -140, 28), 58, 8, -140) + fer(108, 124, 108, 150, 4) + fer(72, 104, 72, 150, 4) + AVANT + disque(J.M, 14)});
  e('dc_serre', 'Développé couché prise serrée', 'Bras', 'b', 'triceps', 'pectoraux epaules_av', 2.5, 'coudes poignets epaules',
    'Mains à largeur d\'épaules, coudes près du corps. Descends en bas de la poitrine, pousse. Compte la barre.',
    {a: {h: [112, 100], t: 180, m: [86, 85], p: [138, 147]}, b: {m: [74, 58]}, f: J => banc(48, 128, 113) + AVANT + disque(J.M, 13)});
  e('barre_front', 'Barre au front (extension triceps couché)', 'Bras', 'b', 'triceps', '', 2.5, 'coudes',
    'Allongé, bras à la verticale. Plie seulement les coudes pour descendre la barre vers le front, puis tends. Commence léger.',
    {a: {h: [116, 100], t: 180, ab: [-98, -205], p: [142, 147]}, b: {ab: [-94, -92]}, f: J => banc(52, 132, 113) + AVANT + disque(J.M, 10)});
  e('pullover_haltere', 'Pull-over haltère', 'Dos', 'h', 'dorsaux pectoraux', 'triceps', 2, 'epaules',
    'Allongé sur le banc, un haltère tenu à deux mains. Descends-le derrière la tête, bras presque tendus, puis reviens au-dessus de la poitrine.',
    {a: {h: [122, 100], t: 180, ab: [-160, -172], p: [148, 147]}, b: {ab: [-86, -90]}, v: .4, f: J => banc(58, 138, 113) + AVANT + haltere(J.M, J.q.ab[1])});
  e('arnold', 'Développé Arnold', 'Épaules', 'h', 'epaules_av epaules_lat', 'triceps', 2, 'epaules coudes',
    'Départ paumes vers toi devant les épaules. Tourne les mains en poussant : en haut, les paumes regardent devant. Note le poids d\'UN haltère.',
    {face: 1, a: {...ASSIS, m: [112, 66]}, b: {m: [124, 33]}, v: .6, f: J => dossierFace + siegeFace + AVANT + haltere(J.M) + haltere(mir(J.M))}, {un: true});
  e('sdt_roumain_barre', 'Soulevé de terre roumain barre', 'Jambes', 'b', 'ischios fessiers', 'lombaires avant_bras', 2.5, 'dos hanches',
    'Barre contre les cuisses, recule les fesses, dos plat, jambes presque tendues. Remonte en serrant les fessiers. Compte la barre.',
    {a: {h: [94, 85], t: -88, ms: [3, 43], p: [92, 147]}, b: {h: [76, 88], t: -18, ms: [-12, 42]}, f: J => AVANT + disque(J.M, 13)});
  e('mollets_halteres', 'Mollets debout avec haltères', 'Jambes', 'h', 'mollets', '', 2, 'chevilles',
    'Avant du pied sur une marche ou un disque. Descends les talons, monte le plus haut possible. Note le poids d\'UN haltère.',
    {a: {h: [92, 86], t: -90, ms: [2, 43], p: [92, 148], pa: -25}, b: {h: [94, 74], p: [94, 135], pa: 38}, f: J => mousse(108, 148, 24, 9) + AVANT + haltere(J.M)}, {un: true});
  e('shrugs_barre', 'Haussements d\'épaules à la barre', 'Dos', 'b', 'trapezes', 'avant_bras', 2.5, 'dos',
    'Barre devant les cuisses, bras tendus. Monte les épaules vers les oreilles, tiens 1 seconde. Compte la barre.',
    {a: {...LEVE, ms: [8, 43]}, b: {ms: [8, 37]}, f: J => AVANT + disque(J.M, 14)});
  e('rotation_russe', 'Rotation russe avec disque', 'Abdos', 'k', 'obliques abdos', '', 2.5, 'dos',
    'Assis, buste un peu en arrière, dos droit. Passe le disque d\'un côté à l\'autre en tournant les épaules. Compte chaque côté.',
    {a: {h: [82, 138], t: -112, ms: [26, 26], p: [128, 144]}, b: {ms: [30, 14]}, f: J => AVANT + disque(J.M, 10) + '<path d="M118 92 A22 8 0 0 0 74 92" class="m-fleche" stroke-width="3"/><path d="M71 100 L73 91 L82 92" class="m-fleche" stroke-width="3"/>'});

  // Autres noms (souvent l'anglais écrit sur les étiquettes) : servent seulement à la recherche
  const ALIAS = {presse: 'leg press', leg_curl_assis: 'seated leg curl', leg_curl_couche: 'lying prone leg curl', abducteurs: 'hip abduction', adducteurs: 'hip adduction',
    mollets_debout: 'standing calf raise', mollets_assis: 'seated calf raise', hip_thrust_machine: 'glute bridge', kickback: 'glute kickback', tirage_horizontal: 'seated cable row rowing',
    rowing_machine: 'tirage horizontal appui poitrine guidé', rowing_disques: 'tirage horizontal appui poitrine poids libre', traction_assistee: 'assisted chin pull up', dips_assistes: 'assisted dip',
    lombaires_banc: 'back extension hyperextension', back_extension: 'lower back lombaires', incline_machine: 'incline press', pec_deck: 'pectoral fly', shoulder_press: 'overhead press', elevation_machine: 'lateral raise',
    oiseau_machine: 'rear delt fly reverse', curl_machine: 'biceps curl preacher', triceps_poulie: 'triceps pushdown extension', triceps_machine: 'triceps press seated dip', crunch_machine: 'abdominal crunch',
    rotation_buste: 'rotary torso rotation', tapis: 'treadmill course marche', velo: 'bike', elliptique: 'cross trainer crosstrainer', rameur: 'rower rowing', escalier: 'stepmill climber stairs'};
  Object.entries(ALIAS).forEach(([id, a]) => { EX[id].alias = a; });

  // ===========================================================================
  // 4) CORPS HUMAIN : AVANT ET ARRIÈRE
  // ---------------------------------------------------------------------------
  // On ne dessine que la moitié droite ; l'autre moitié est son miroir (scale(-1, 1)).
  // Chaque muscle est une forme ; sa couleur dépend de son niveau : 0 repos, 1 aide, 2 travaillé, 3 très travaillé.
  // ===========================================================================
  const SILHOUETTE = 'M59.5 28 L66 28 C66 36 69 40 78 42 C89 43 95 50 95 61 C96 73 100 82 102 92 C105 104 108 114 109 124 L112 134 C112 142 106 144 103 138 L99 125 C94 113 90 103 88 91 C87 82 86 76 85 71 C85 85 81 94 80 104 C80 114 86 122 87 134 C89 152 86 168 82 184 C85 198 84 211 79 226 L80 237 L86 244 C86 248 70 248 68 245 L68 230 C66 214 66 200 67 186 C65 168 63 154 61 140 L59.5 140 Z';
  const AVANT_BRAS = 'M90 96 C94 93 99 94 101.5 99 C104 109 106 117 107 123 L101 125 C96 115 92 107 90 96 Z';
  const FACE = {                                               // muscles visibles de face
    trapezes: 'M66.5 35 C68 40 72 42 78 43 L64 45.5 Z',
    pectoraux: 'M61 50 C67 46 76 46 82 52 C85 60 83 69 75 72 C68 74 62 72 61 68 Z',
    epaules_av: 'M79 45.5 C83 45 87 46 88.5 48 C89 56 89 64 87 70 C84 65 83 56 79 45.5 Z',
    epaules_lat: 'M90 49 C94 53 94.500 60 94.500 66 C93.500 71 91.500 73 89 72 C91 64 91 56 90 49 Z',
    biceps: 'M87 73 C92 74.500 95 81 96.500 90 C95 95 91 95 89.500 91 C88 85 86 79 87 73 Z',
    avant_bras: AVANT_BRAS,
    abdos: 'M61 76 L69 75 L69 84 L61 85 Z M61 87 L69.500 86 L70 95 L61 96 Z M61 98 L70 97 L70 106 L61 107 Z M61 109 L70 108 C70 118 67 127 61 134 Z',
    obliques: 'M71 76 C76 75 81 73 83.500 72 C83 85 79 95 78 104 C78 112 81 118 83 123 C78 124 74 126 71 128 Z',
    adducteurs: 'M62 138 L66 137 C67 149 69 160 70 172 C66 163 63 151 62 138 Z',
    quadriceps: 'M68 136 C73 131 81 127 85 130 C88 146 86 164 80.500 180 C78 185 73 185 71 181 C71 166 69 151 68 136 Z',
    mollets: 'M78.500 190 C83 198 82 211 77.500 222 C76.500 211 77 201 78.500 190 Z M70 191 C68 200 69 211 71.500 221 C73 211 72.500 201 70 191 Z'};
  const DOS = {                                                // muscles visibles de dos
    trapezes: 'M61 31 L65.500 34 C67 41 73 43.500 80 45 C76 54 67 62 61 86 Z',
    epaules_arr: 'M82 45.500 C90 46 94.500 53 94.500 63 C93.500 69 91 72 88 71 C86 62 84 54 82 45.500 Z',
    epaules_lat: '',
    triceps: 'M86.500 73 C92 74 95.500 82 97 91 C95 97 91 96 89.500 92 C87.500 86 86 80 86.500 73 Z',
    avant_bras: AVANT_BRAS,
    dorsaux: 'M80 52 C83 58 84.500 65 84 72 C83 86 80 94 78.500 101 C72 101 66 102 61.500 105 L61.500 90 C66 74 73 64 80 52 Z',
    lombaires: 'M61.500 107 C66 104 72 103 77.500 104 C78 109 77 113 74 116 C69 118 65 121 61.500 125 Z',
    moyen_fessier: 'M79 107 C81 115 86 121 86.500 130 C82 124 76 121 69 121.500 C73 118 78 114 79 107 Z',
    fessiers: 'M61.500 128 C68 122 80 122 86.500 134 C88 145 82 152 74 152.500 C66 153 61.500 149 61.500 141 Z',
    ischios: 'M64 155 C72 157 81 156 86.500 150 C86.500 163 83 175 80 185 C76 183 73 183 69.500 185 C67 174 65 165 64 155 Z',
    adducteurs: '',
    mollets: 'M69 189 C73 185 80 186 82 192 C84.500 204 81 214 77.500 223 L71 223 C68 211 66.500 199 69 189 Z'};
  // niveaux : {muscle: 0 à 3} ; renvoie le SVG des deux vues côte à côte
  function corps(niveaux = {}){
    const vue = (muscles, decal, titre) => {
      const moitie = `<path d="${SILHOUETTE}" class="c-peau"/>` + Object.entries(muscles).filter(([, d]) => d).map(([m, d]) =>
        `<path d="${d}" class="c-muscle n${niveaux[m] || 0}"><title>${MUSCLES[m]}</title></path>`).join('');
      return `<g transform="translate(${decal} 0)"><g>${moitie}</g><g transform="translate(120 0) scale(-1 1)">${moitie}</g>` +
        `<ellipse cx="60" cy="16" rx="9.500" ry="12.500" class="c-peau"/><text x="60" y="262" text-anchor="middle" class="c-titre">${titre}</text></g>`;
    };
    return `<svg viewBox="0 0 250 268" class="m-corps-svg" role="img" aria-label="Muscles travaillés, de face et de dos">${vue(FACE, 2, 'Avant')}${vue(DOS, 128, 'Arrière')}</svg>`;
  }
  // Muscles d'UN exercice : principaux en rouge vif, aidants en rouge clair
  const niveauxEx = ex => Object.fromEntries([...ex.s.map(m => [m, 1]), ...ex.p.map(m => [m, 3])]);
  // Nombre de séries reçues par chaque muscle : 1 par série s'il est principal, 0,5 s'il aide
  function charge(fiches){
    const c = {};
    for (const f of fiches){ const ex = EX[f.ex]; if (!ex || ex.cardio) continue;   // le cardio ne compte pas comme des séries de musculation
      ex.p.forEach(m => c[m] = (c[m] || 0) + f.s.length); ex.s.forEach(m => c[m] = (c[m] || 0) + f.s.length / 2); }
    return c;
  }
  // Séries -> niveau de rouge : moins de 2 = clair, moins de 5 = moyen, au-delà = vif
  // (les muscles utilisés seulement en cardio sont en rouge clair)
  const niveauxCharge = (c, fiches = []) => ({...Object.fromEntries(fiches.filter(f => EX[f.ex]?.cardio).flatMap(f => EX[f.ex].p).map(m => [m, 1])),
    ...Object.fromEntries(Object.entries(c).map(([m, n]) => [m, n < 2 ? 1 : n < 5 ? 2 : 3]))});

  // ===========================================================================
  // 5) CALCULS : MAX ESTIMÉ ET CONSEIL POUR LA PROCHAINE SÉANCE
  // ===========================================================================
  const kg = v => String(Math.round(v * 10) / 10).replace('.', ',') + '\u00a0kg';     // 32.5 -> "32,5 kg" ; espace insécable : « kg » ne passe jamais seul à la ligne
  // Max estimé sur 1 répétition, formule d'Epley : charge × (1 + répétitions / 30).
  // Au-delà de 12 répétitions la formule devient fausse : on n'utilise pas ces séries.
  const max1 = s => s.r === 1 ? s.k : s.k * (1 + s.r / 30);
  function maxEstime(fiches){
    const v = fiches.flatMap(f => f.s).filter(s => s.k > 0 && s.r >= 1 && s.r <= 12).map(max1);
    return v.length ? Math.round(Math.max(...v) * 2) / 2 : null;   // arrondi au demi-kilo
  }
  // Arrondit à une charge possible : multiple du « pas » si l'ancienne charge en était un, sinon au kilo
  const arrondir = (v, ancien, pas) => { const p = Math.abs(ancien / pas - Math.round(ancien / pas)) < .01 ? pas : Math.min(pas, 1); return Math.max(0, Math.round(v / p) * p); };

  // ---------- Cardio : durée, rythme, distance ----------
  // Trois grandeurs liées par distance = rythme × durée : en connaître deux donne la troisième.
  // Un effort s'écrit {d: durée en secondes, v: rythme, q: distance (ou marches, ou sauts), p: pente en %, n: niveau de la machine}
  const RYTHMES = {                                            // par : durée (en s) de l'unité de rythme (km par HEURE, marches par MINUTE)
    vitesse:  {par: 3600, unite: 'km/h',        quoi: 'km'},
    rameur:   {par: 3600, unite: 'km/h',        quoi: 'km'},    // affiché en temps pour 500 m, comme sur la machine
    escalier: {par: 60,   unite: 'marches/min', quoi: 'marches'},
    sauts:    {par: 60,   unite: 'sauts/min',   quoi: 'sauts'}};
  const MARCHES_ETAGE = 16;                                    // un étage = environ 16 marches (convention courante des escaliers de salle)
  const virgule = (v, n = 1) => String(Math.round(v * 10 ** n) / 10 ** n).replace('.', ',');   // 8.25 -> "8,3"
  // Durée lisible : 425 -> "7 min 05", 45 -> "45 s", 3900 -> "1 h 05"
  const duree = s => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60, z = x => String(x).padStart(2, '0');
    return h ? `${h} h ${z(m)}` : m ? `${m} min${r ? ' ' + z(r) : ''}` : `${r} s`; };
  // Allure = l'inverse de la vitesse : secondes pour faire « km » kilomètres ; 3,2 km/h -> 3600 / 3,2 = 1125 s = 18 min 45 par km
  const allure = (v, km = 1) => v > 0 ? 3600 / v * km : null;
  const vitesseDe = (sec, km = 1) => sec > 0 ? 3600 * km / sec : null;               // calcul inverse : allure -> vitesse
  const mmss = s => { s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };   // 1125 -> "18:45"
  // Recalcule la grandeur manquante ; champ = celle que l'utilisateur vient de modifier ('d', 'v' ou 'q')
  function completer(b, champ, genre){
    const T = RYTHMES[genre].par, x = {...b};
    if (champ === 'q' && x.q > 0){ if (x.d > 0) x.v = x.q * T / x.d; else if (x.v > 0) x.d = Math.round(x.q * T / x.v); }   // distance saisie -> rythme (ou durée)
    else if (x.v > 0 && x.d > 0) x.q = x.v * x.d / T;           // durée ou rythme modifié -> distance
    else if (x.q > 0 && x.d > 0) x.v = x.q * T / x.d;           // pas encore de rythme : on le déduit
    return x;
  }
  // "7 min à 3,2 km/h (18:45 /km), 0,37 km, pente 2 %"
  function texteEffort(b, genre){
    const t = [duree(b.d)];
    if (b.v > 0) t[0] += genre === 'vitesse' ? ` à ${virgule(b.v)} km/h (${mmss(allure(b.v))} /km)` : genre === 'rameur' ? ` à ${mmss(allure(b.v, .5))} /500 m` : ` à ${Math.round(b.v)} ${RYTHMES[genre].unite}`;
    if (b.q > 0) t.push(genre === 'vitesse' ? virgule(b.q, 2) + ' km' : genre === 'rameur' ? Math.round(b.q * 1000) + ' m' : genre === 'escalier' ? `${virgule(b.q / MARCHES_ETAGE, 0)} étages` : `${Math.round(b.q)} sauts`);
    if (b.p) t.push(`pente ${virgule(b.p)} %`);
    if (b.n) t.push(`niveau ${virgule(b.n)}`);
    return t.join(', ');
  }
  // Total d'une séance de cardio : durée et distance additionnées, rythme moyen
  function totalCardio(f){
    const g = EX[f.ex].cardio, a = f.s.filter(b => b.d > 0 && b.q > 0), d = f.s.reduce((t, b) => t + (b.d || 0), 0);
    const q = a.reduce((t, b) => t + b.q, 0), dq = a.reduce((t, b) => t + b.d, 0);     // la moyenne ne compte que les efforts dont on connaît la distance
    return {d, q: q || null, v: q ? q * RYTHMES[g].par / dq : null};
  }
  // Texte d'une liste de séries, quel que soit l'exercice : "3 × 12 à 32 kg", "2 × 45 s", "7 min à 3,2 km/h…"
  function texteSeries(s, ex){
    if (ex.cardio) return s.map(b => texteEffort(b, ex.cardio)).join(' + ');
    const g = [];                                              // regroupe les séries identiques qui se suivent
    s.forEach(x => { const d = g[g.length - 1]; if (d && d.r === x.r && d.d === x.d && d.k === x.k && !d.m === !x.m) d.fois++; else g.push({...x, fois: 1}); });
    return g.map(x => `${x.m ? 'max ' : ''}${x.fois > 1 ? x.fois + ' × ' : ''}${ex.sec ? duree(x.d) : x.r + (x.fois > 1 ? '' : ' rép.')}${x.k ? ' à ' + kg(x.k) : ''}`).join(', ');
  }
  // Rythme de course digne d'un champion : sans doute une erreur de saisie (allure tapée à la place de la vitesse)
  const invraisemblable = (b, ex) => ex.id === 'tapis' && b.v > 16 && b.d >= 180 || ex.cardio === 'vitesse' && b.v > 60 || ex.cardio === 'rameur' && b.v > 21;

  // Conseil cardio : d'abord la durée (jusqu'à 30 min), ensuite le rythme.
  // Petites marches : 5 à 10 % de durée en plus (1 minute au moins), ou 2 à 5 % de rythme en plus.
  const CIBLE = 1800;                                          // 30 minutes, en secondes
  function conseilCardio(ex, f, base, jours){
    const T = totalCardio(f), der = f.s[f.s.length - 1], res = f.f || 'b';
    let d = T.d, v = T.v, etat = 'garde', titre, pourquoi;
    const plus = pc => Math.max(60, Math.round(T.d * pc / 60) * 60);   // supplément arrondi à la minute, 1 minute au moins
    if (jours > 21){ d = T.d * .8; etat = 'moins'; titre = 'Reprends en douceur'; pourquoi = `${jours} jours sans cet exercice`; }
    else if (res === 'd'){ if (v) v *= .95; else d *= .9; etat = 'moins'; titre = v ? 'Ralentis un peu' : 'Fais un peu plus court'; pourquoi = 'c\'était trop dur : mieux vaut finir sans être épuisé'; }
    else if (base.sensible.length){ titre = 'Garde la même chose, ménage-toi'; pourquoi = 'zone à ménager : ' + base.sensible.map(z => ZONES[z].toLowerCase()).join(', ') + (ex.id === 'tapis' && base.sensible.some(z => z === 'genoux' || z === 'chevilles') ? ' (le vélo évite les chocs)' : ''); }
    else if (T.d < CIBLE){ d = Math.min(CIBLE, T.d + plus(res === 'f' ? .1 : .05)); etat = 'plus'; titre = 'Tiens un peu plus longtemps'; pourquoi = 'on allonge d\'abord la durée jusqu\'à 30 minutes, sans changer le rythme'; }
    else if (v){ v *= res === 'f' ? 1.05 : 1.02; etat = 'plus'; titre = 'Accélère un peu'; pourquoi = 'tu tiens déjà 30 minutes : on augmente maintenant le rythme'; }
    else { titre = 'Continue comme ça'; pourquoi = 'tu tiens déjà 30 minutes ; note le rythme pour un conseil plus précis'; }
    d = Math.round(d / 30) * 30 || 30;                         // durée arrondie à 30 s
    if (v) v = RYTHMES[ex.cardio].par === 60 ? Math.round(v) : Math.round(v * 10) / 10;   // réglage possible sur la machine
    const b = completer({d, v: v || null, q: null, p: der.p || 0, n: der.n || 0}, 'v', ex.cardio);
    return {...base, etat, charge: null, titre, pourquoi, jours, modele: [b], texte: texteEffort(b, ex.cardio) + (f.s.length > 1 ? ' en moyenne, pauses comprises.' : '.')};
  }
  // Conseil des exercices tenus dans le temps (gainage…) : 5 ou 10 secondes de plus, puis une variante plus dure après 1 minute
  function conseilTemps(ex, f, base, jours){
    const k = Math.max(...f.s.map(s => s.k || 0)), r = Math.min(...f.s.filter(s => (s.k || 0) === k).map(s => s.d)), res = f.f || 'b';
    let d = r, etat = 'garde', titre, pourquoi;
    if (jours > 21){ d = r * .8; etat = 'moins'; titre = 'Reprends en douceur'; pourquoi = `${jours} jours sans cet exercice`; }
    else if (res === 'd'){ d = r < 20 ? r * .9 : r; titre = 'Garde ce temps, soigne la position'; pourquoi = 'c\'était trop dur : consolide avant d\'allonger'; }
    else if (base.sensible.length){ titre = 'Garde le même temps, ménage-toi'; pourquoi = 'zone à ménager : ' + base.sensible.map(z => ZONES[z].toLowerCase()).join(', '); }
    else if (r >= 60){ titre = 'Une minute, bravo : rends-le plus dur'; pourquoi = 'au-delà d\'une minute, une variante plus difficile ou un peu de poids est plus utile que du temps en plus'; }
    else { d = Math.min(60, r + (res === 'f' ? 10 : 5)); etat = 'plus'; titre = 'Tiens quelques secondes de plus'; pourquoi = `tu as tenu ${duree(r)} à chaque série`; }
    d = Math.max(5, Math.round(d));
    return {...base, etat, charge: k || null, titre, pourquoi, jours, modele: Array.from({length: base.series}, () => ({d, k, m: 0})),
      texte: `${base.series} séries de ${duree(d)}${k ? ' à ' + kg(k) + (ex.un ? ' par haltère' : '') : ''}. Repos : 1 min.`};
  }

  // Cran suivant (sens = 1) ou précédent (sens = -1) : vraie plaque de la machine si on la connaît, sinon le « pas » habituel
  function cran(ex, k, sens){
    if (!ex.plaques) return Math.max(0, k + sens * ex.pas);
    const l = ex.plaques.filter(p => sens > 0 ? p > k : p < k);
    return l.length ? (sens > 0 ? l[0] : l[l.length - 1]) : k;   // déjà au bout de la pile : on ne bouge pas
  }
  // conseil(exercice, fiches de cet exercice de la plus ancienne à la plus récente, objectif, zones à ménager, date du jour)
  // Principe de la « double progression », comme une régulation :
  //   consigne = fourchette de répétitions de l'objectif ; mesure = répétitions réussies + ressenti ;
  //   correction = d'abord plus de répétitions, puis plus de poids quand le haut de la fourchette est atteint.
  function conseil(ex, fiches, objectif = 'muscle', zones = [], jour = null){
    const o = OBJECTIFS[objectif] || OBJECTIFS.muscle;
    const sensible = ex.z.filter(z => zones.includes(z));       // articulations à ménager touchées par cet exercice
    const f = [...fiches].reverse().find(x => x.s.some(s => !s.m));   // dernière séance avec au moins une série classique
    const base = {series: o.series, bas: o.bas, haut: o.haut, repos: o.repos, sensible};
    const jours = jour && f ? Math.round((Date.parse(jour) - Date.parse(f.t.slice(0, 10))) / 864e5) : 0;   // jours depuis la dernière fois
    if (ex.cardio) return f ? conseilCardio(ex, f, base, jours) : {...base, etat: 'debut', charge: null, titre: 'Première fois', modele: null,
      texte: 'Fais 10 minutes à un rythme où tu peux encore parler. Note la durée et le rythme affichés par la machine : le reste se calcule tout seul.'};
    if (ex.sec) return f ? conseilTemps(ex, f, base, jours) : {...base, etat: 'debut', charge: null, titre: 'Première fois', modele: null,
      texte: `Fais ${o.series} séries de 20 à 30 secondes, en gardant une position propre.`};
    if (!f) return {...base, etat: 'debut', charge: null, reps: o.bas, titre: 'Première fois',
      texte: `Choisis une charge légère que tu peux soulever ${o.haut} fois en gardant 2 ou 3 répétitions en réserve. Fais ${o.series} séries de ${o.bas} à ${o.haut}.`};
    const classiques = f.s.filter(s => !s.m);
    const c = ex.aide ? Math.min(...classiques.map(s => s.k)) : Math.max(...classiques.map(s => s.k));   // charge de travail = la plus difficile utilisée
    const r = Math.min(...classiques.filter(s => s.k === c).map(s => s.r));   // on regarde la série la moins réussie à cette charge
    const res = f.f || 'b';                                    // ressenti ; « Bien » si rien n'a été touché
    let pc = 0, reps, etat, titre, pourquoi;                   // pc = changement de DIFFICULTÉ en % (positif = plus dur)
    if (res === 'd'){                                          // --- trop dur ---
      if (r < o.bas){ pc = -10; reps = o.bas; etat = 'moins'; titre = 'C\'était trop : allège'; pourquoi = `trop dur et moins de ${o.bas} répétitions`; }
      else if (r > o.haut){ reps = o.haut; etat = 'garde'; titre = 'Garde la charge, fais moins de répétitions'; pourquoi = `trop dur, mais tu as dépassé les ${o.haut} répétitions visées`; }
      else { reps = r; etat = 'garde'; titre = 'Garde la même charge'; pourquoi = 'trop dur, mais les répétitions sont bonnes : consolide'; }
    } else if (r >= o.haut){                                   // --- haut de la fourchette atteint : on augmente ---
      pc = r >= o.haut + 8 ? 20 : res === 'f' ? 10 : 5;        // très au-dessus de la fourchette : la charge est nettement trop légère
      reps = o.bas; etat = 'plus'; titre = r >= o.haut + 8 ? 'Pas assez lourd pour ton objectif : monte' : 'Tu peux augmenter';
      pourquoi = `tu as réussi ${r} répétitions, le haut de la fourchette est ${o.haut}`;
    } else if (r >= o.bas){                                    // --- dans la fourchette ---
      if (res === 'f'){ pc = 5; reps = o.bas; etat = 'plus'; titre = 'Tu peux augmenter un peu'; pourquoi = 'c\'était facile et les répétitions sont bonnes'; }
      else { reps = r + 1; etat = 'garde'; titre = 'Bien réglé : une répétition de plus'; pourquoi = `bonne charge, vise ${o.haut} répétitions avant d'augmenter`; }
    } else {                                                   // --- moins de répétitions que la fourchette ---
      if (res === 'f'){ reps = o.bas; etat = 'garde'; titre = 'Même charge, plus de répétitions'; pourquoi = `c'était facile : va jusqu'à ${o.bas} répétitions`; }
      else { pc = -5; reps = o.bas; etat = 'moins'; titre = 'Un peu trop lourd pour ton objectif'; pourquoi = `moins de ${o.bas} répétitions réussies`; }
    }
    if (sensible.length && pc > 0){                            // zone à ménager : jamais d'augmentation de charge
      pc = 0; reps = Math.min(r, o.haut); etat = 'garde'; titre = 'Garde la charge, ménage-toi'; pourquoi = 'zone à ménager : ' + sensible.map(z => ZONES[z].toLowerCase()).join(', ');
    }
    // Longue pause (plus de 3 semaines) : on reprend 10 % plus léger, quel que soit le résultat d'avant
    if (jours > 21){ pc = Math.min(pc, 0) - 10; reps = o.bas; etat = 'moins'; titre = 'Reprends en douceur'; pourquoi = `${jours} jours sans cet exercice`; }
    // Passage du pourcentage à une vraie charge ; machine assistée : plus difficile = MOINS de poids
    let n = c;
    if (pc < 0 && !c && ex.aide) n = 2 * ex.pas;               // assistée, faite sans aide et trop dure : on remet un peu d'aide
    else if (pc < 0 && !c){ reps = r; titre = 'Fais ce que tu peux, proprement'; pourquoi = 'poids du corps : garde une ou deux répétitions en réserve et progresse petit à petit'; }
    else if (pc && c > 0){
      const sens = (pc > 0 ? 1 : -1) * (ex.aide ? -1 : 1);     // +1 : on ajoute du poids, -1 : on en enlève
      const vise = c * (1 + sens * Math.abs(pc) / 100);        // charge idéale, pas forcément réglable
      if (ex.plaques){                                         // pile connue : plaque la plus proche, mais au moins un cran de changement
        n = ex.plaques.reduce((a, p) => Math.abs(p - vise) < Math.abs(a - vise) ? p : a);
        if (sens > 0 ? n <= c : n >= c) n = cran(ex, c, sens);
      } else n = arrondir(vise, c, ex.pas);
      if (!ex.plaques && sens > 0 && n <= c) n = c + ex.pas;   // au moins un cran de changement
      if (!ex.plaques && sens < 0 && n >= c) n = Math.max(0, c - ex.pas);
      if (ex.plaques && pc > 0 && n === c){ reps = r + 1; etat = 'garde'; titre = 'Tu es au maximum de la machine : ajoute des répétitions'; }
      // Plaque suivante beaucoup plus lourde (plus de 15 %) : on gagne d'abord 3 répétitions de marge
      else if (ex.plaques && pc > 0 && (n - c) / c > .15 && r < o.haut + 3){ reps = r + 1; titre = 'Encore quelques répétitions avant la plaque suivante'; etat = 'garde';
        pourquoi = `la plaque suivante (${kg(n)}) est nettement plus lourde : vise d'abord ${o.haut + 3} répétitions`; n = c; }
    } else if (pc > 0 && !ex.aide){                            // poids du corps (0 kg) : on ajoute des répétitions, pas des kilos
      reps = r + 2; titre = 'Ajoute des répétitions'; }
    else if (!c && r > o.haut) reps = r;                       // poids du corps : ne pas redescendre les répétitions déjà acquises
    if (ex.aide && n !== c && jours <= 21) titre = n < c ? 'Tu progresses : prends moins d\'aide' : 'C\'était trop dur : prends plus d\'aide';   // machine assistée : vocabulaire inversé
    return {...base, etat, modele: Array.from({length: o.series}, () => ({r: reps, k: n, m: 0})), charge: n, reps, titre, avant: c, faites: r, jours,
      texte: `${o.series} séries de ${reps} répétitions${n > 0 ? ' à ' + kg(n) + (ex.un ? ' par haltère' : ex.aide ? ' d\'aide' : '') : ''}. Repos : ${o.repos}.`, pourquoi};
  }

  return {MUSCLES, GROUPES, TYPES, ZONES, OBJECTIFS, RESSENTIS, EX, dessin, scene, corps, niveauxEx, charge, niveauxCharge, conseil, cran, maxEstime, kg,
    RYTHMES, MARCHES_ETAGE, duree, allure, vitesseDe, mmss, virgule, completer, totalCardio, texteSeries, invraisemblable};
})();
if (typeof module !== 'undefined') module.exports = MUSCU;      // permet de tester ce fichier avec Node.js, hors du navigateur
