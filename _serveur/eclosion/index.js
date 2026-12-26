// 🌸 Rappels de Mission éclosion (co-NAÎTRE), décembre 2026.
// Toutes les 10 minutes : pour chaque appareil qui a activé le rappel (epanouissement_global/push_clientes/<code>/<clé>/ecl = { on, h }),
// lit le résumé de la fleur { l: dernier jour actif, s: série, p: pause } et envoie, à l'heure choisie, un message les 3 premiers jours
// sans rien de fait, puis plus aucun. Le texte est neutre : jamais de donnée personnelle.
// Pour tout arrêter : mettre epanouissement_global/rappels_config/eclosion à false.
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');
const logger = require('firebase-functions/logger');
admin.initializeApp();

const G = 'epanouissement_global';
const URL_APPLI = 'https://anaisfittraining-afk.github.io/Mon-epanouissement-personnel/?client=';
const FENETRE = 30; // minutes : un passage manqué est rattrapé au suivant, jamais plus d'une demi-heure après l'heure choisie
const RAPPELS = 3;

function maintenantParis(ms) {
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Paris', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
  return { jour: p.year + '-' + p.month + '-' + p.day, min: +p.hour * 60 + +p.minute };
}
const estJour = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const ecart = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
function aLHeure(dev, now) {
  const c = dev && dev.ecl;
  if (!dev || !dev.t || !c || !c.on || c.s === now.jour) return false;
  const h = String(c.h || '18:00').split(':').map(Number), e = now.min - (h[0] * 60 + h[1]);
  return e >= 0 && e < FENETRE;
}
// Numéro du rappel à envoyer (1 à 3), ou 0. r = résumé préparé par l'appli
function numero(r, jour) {
  if (!r || r.p || !estJour(r.l)) return 0;
  const n = ecart(r.l, jour);
  return n >= 1 && n <= RAPPELS ? n : 0;
}
function texte(n, serie) {
  const s = +serie || 0;
  if (n === 1) return s > 1 ? 'Une petite chose pour toi ce soir, et ta série de ' + s + ' jours continue.' : 'Une petite chose pour toi ce soir ? Ta fleur t’attend.';
  if (n === 2) return s > 1 ? 'Ta série de ' + s + ' jours est encore là. Une seule chose suffit pour la garder.' : 'Une victoire, un verre d’eau : une seule chose suffit.';
  return 'Ta fleur n’a rien perdu. Une petite chose ce soir, et elle reste bien ouverte.';
}
exports._test = { maintenantParis, aLHeure, numero, texte };

exports.rappelsEclosion = onSchedule({ schedule: 'every 10 minutes', timeZone: 'Europe/Paris', region: 'europe-west1' }, async () => {
  const db = admin.database();
  if ((await db.ref(G + '/rappels_config/eclosion').get()).val() === false) { logger.info('Rappels éclosion : coupés dans la configuration.'); return; }
  const now = maintenantParis(Date.now()), parCode = {};
  (await db.ref(G + '/push_clientes').get()).forEach((c) => {
    const v = c.val() || {};
    const l = Object.keys(v).filter((k) => aLHeure(v[k], now)).map((k) => ({ ref: c.ref.child(k), t: v[k].t }));
    if (l.length) parCode[c.key] = l;
  });
  let ok = 0, tot = 0;
  await Promise.all(Object.keys(parCode).map(async (code) => {
    let r = null;
    try {
      const v = (await db.ref('epanouissement/' + code + '/keys/c_' + code + '_mep_eclosion_v1/v').get()).val();
      r = (JSON.parse(v || 'null') || {}).r;
    } catch (e) { logger.error('Rappels éclosion : résumé illisible.'); }
    const n = numero(r, now.jour); if (!n) return;
    await Promise.all(parCode[code].map(async (a) => {
      tot++;
      await a.ref.update({ 'ecl/s': now.jour }); // noté avant l'envoi : jamais deux fois le même jour
      try {
        await admin.messaging().send({ token: a.t, data: { title: 'Mission éclosion', body: texte(n, r.s), tag: 'eclosion-' + now.jour, url: URL_APPLI + encodeURIComponent(code) + '&go=eclosion' }, webpush: { headers: { Urgency: 'high', TTL: '10800' } } });
        ok++;
      } catch (err) {
        const c = (err && err.code) || '';
        logger.error('Rappels éclosion : échec d\'envoi : ' + (c || 'inconnu'));
        if (/registration-token-not-registered|invalid-registration-token/.test(c)) await a.ref.remove();
      }
    }));
  }));
  logger.info('Rappels éclosion : ' + ok + '/' + tot + ' envoyé(s).');
});
