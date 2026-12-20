'use strict';

// Das Gehirn: übersetzt einen Spieler-Befehl (freier Text) in ein Plan-JSON.
// Mit AI_API_KEY: echte KI (OpenAI-kompatible Schnittstelle). Sonst: eingebautes Blitz-Gehirn.

const STRATS = ['aggressive', 'defensive', 'evasive', 'balanced', 'tricky', 'berserk'];
const TARGETS = ['nearest', 'weakest', 'strongest', 'random', 'leader'];
const APPROACHES = ['charge', 'circle', 'flank', 'keep_distance', 'zigzag'];
const CONDS = ['always', 'enemy_close', 'enemy_far', 'enemy_aiming', 'enemy_knocked', 'enemy_arms', 'enemy_blocking', 'enemy_shooting', 'me_low_hp', 'enemy_low_hp', 'outnumbered', 'cornered', 'incoming_shot'];
const ACTS = ['charge', 'push', 'shoot', 'dash', 'dodge', 'block', 'circle', 'strafe_left', 'strafe_right', 'retreat', 'spin', 'taunt', 'arms_out', 'arms_in', 'stop', 'berserk', 'flip', 'backflip', 'frontflip', 'sideflip', 'jump'];
const TRICKS = ['none', 'backflip', 'frontflip', 'sideflip', 'jump'];
const TRICK_SHOTS = ['none', 'foot_shoot', 'air_shoot'];

const BASE = {
  robotName: 'Robo', strategy: 'balanced', target: 'nearest', approach: 'circle', preferredRange: 170,
  aggression: 0.6, caution: 0.4, dodge: 0.5,
  trick: 'none', trickWhen: 'always', trickShot: 'none', sequence: [],
  armsOut: false, useShoot: true, usePush: true, useBlock: false, useDash: true, useSpin: false, useTaunt: false,
  rules: [], summary: 'Kämpft ausgewogen aus der Distanz.'
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, a, b, d) => { const n = Number(v); return Number.isFinite(n) ? clamp(n, a, b) : d; };
const pick = (v, list, d) => { const s = String(v == null ? '' : v).toLowerCase().trim(); return list.includes(s) ? s : d; };
const flag = (v, d) => typeof v === 'boolean' ? v : (v === 1 || v === 'true' || v === 'ja' || v === 'yes' ? true : (v === 0 || v === 'false' || v === 'nein' || v === 'no' ? false : d));
const clean = (v, max) => String(v == null ? '' : v).replace(/[<>&"]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);

function normPlan(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const p = Object.assign({}, BASE);
  p.robotName = clean(r.robotName || r.name, 20) || BASE.robotName;
  p.strategy = pick(r.strategy, STRATS, BASE.strategy);
  p.target = pick(r.target, TARGETS, BASE.target);
  p.approach = pick(r.approach, APPROACHES, BASE.approach);
  p.preferredRange = num(r.preferredRange, 60, 420, BASE.preferredRange);
  p.aggression = num(r.aggression, 0, 1, BASE.aggression);
  p.caution = num(r.caution, 0, 1, BASE.caution);
  p.dodge = num(r.dodge, 0, 1, BASE.dodge);
  p.trick = pick(r.trick, TRICKS, BASE.trick);
  p.trickWhen = pick(r.trickWhen, CONDS, BASE.trickWhen);
  p.trickShot = pick(r.trickShot, TRICK_SHOTS, BASE.trickShot);
  p.sequence = Array.isArray(r.sequence)
    ? r.sequence.map(x => typeof x === 'string' ? x : (x && typeof x === 'object' ? (x.do || x.action) : '')).map(x => pick(x, ACTS, '')).filter(Boolean).slice(0, 6)
    : [];
  const seqHasTrick = p.sequence.some(x => x === 'flip' || x === 'backflip' || x === 'frontflip' || x === 'sideflip' || x === 'jump');
  if (p.trick === 'none') { p.trickWhen = 'always'; if (!seqHasTrick) p.trickShot = 'none'; }
  p.armsOut = flag(r.armsOut, BASE.armsOut);
  p.useShoot = flag(r.useShoot, BASE.useShoot);
  p.usePush = flag(r.usePush, BASE.usePush);
  p.useBlock = flag(r.useBlock, BASE.useBlock);
  p.useDash = flag(r.useDash, BASE.useDash);
  p.useSpin = flag(r.useSpin, BASE.useSpin);
  p.useTaunt = flag(r.useTaunt, BASE.useTaunt);
  if (Array.isArray(r.rules)) {
    p.rules = r.rules.map(x => x && typeof x === 'object' ? { when: pick(x.when, CONDS, ''), do: pick(x.do, ACTS, '') } : null)
      .filter(x => x && x.when && x.do).slice(0, 8);
  }
  p.summary = clean(r.summary, 220) || BASE.summary;
  if (p.strategy === 'berserk') { p.aggression = Math.max(p.aggression, 0.9); p.caution = Math.min(p.caution, 0.1); }
  if (p.armsOut) p.usePush = true;
  return p;
}

// ---------- Eingebautes Blitz-Gehirn (ohne Schlüssel, immer verfügbar) ----------
function analyzeLocal(prompt) {
  const raw = ' ' + String(prompt || '').toLowerCase() + ' ';
  const rawHas = (...ws) => ws.some(w => raw.includes(w));
  const p = Object.assign({}, BASE, { rules: [] });

  // Tricks zuerst erkennen. Die Trick-Wörter werden danach aus dem Text entfernt,
  // damit "Überschlag" oder "Sprung" nicht als Schlag oder Sprint zählen.
  const backflip = rawHas('backflip', 'back flip', 'backflipp', 'salto rückw', 'rückwärtssalto', 'rueckwaertssalto', 'salto nach hinten', 'überschlag nach hinten', 'ueberschlag nach hinten', 'flickflack');
  const frontflip = rawHas('frontflip', 'front flip', 'salto vorw', 'vorwärtssalto', 'vorwaertssalto', 'salto nach vorne', 'salto nach vorn', 'überschlag nach vorne', 'ueberschlag nach vorne', 'vorwärtsüberschlag');
  const sideflip = rawHas('sideflip', 'side flip', 'seitlichen salto', 'salto seitw', 'seitwärtssalto', 'radschlag');
  const jumpW = rawHas('spring', 'sprung', 'hüpf', 'huepf', 'jump', 'abheben', 'abspring', 'hoch in die luft', 'hochspring');
  const genericFlip = rawHas(' salto', 'überschlag', 'ueberschlag', 'flickflack', 'akrobat', 'purzelbaum', 'rolle rückw', 'rolle rueckw', ' flip');
  const airW = rawHas('in der luft', 'aus der luft', 'in der höhe', 'während des sprung', 'während des flug', 'im flug', 'fliegend');
  const footW = rawHas('fuß', 'fuss', 'fußlaser', 'fusslaser', 'fuß-laser', 'fuß laser', 'fuss laser', 'füßen', 'fuessen', 'bein', 'beinen', 'sohle', 'verse', 'zeh', 'zehen');
  const footLaserW = rawHas('fußlaser', 'fusslaser', 'fuß-laser', 'fuß laser', 'fuss laser', 'foot laser', 'laser aus dem fuß', 'laser aus dem fuss');

  const t = raw
    .replace(/back ?flip\w*|front ?flip\w*|side ?flip\w*|flickflack|radschlag|überschlag\w*|ueberschlag\w*|vorwärtsüberschlag|salto\w*|sprung\w*|spring\w*|hüpf\w*|huepf\w*|jump\w*|abheben|abspring\w*|hochspring\w*/g, ' ');
  const has = (...ws) => ws.some(w => t.includes(w));

  const arms = has('arm', 'ausstreck', 'ausfahr', 'box', 'schlag', 'prügel', 'umarm', 'klammer', 'pack zu', 'pack ihn', 'greif zu');
  const push = has('stoß', 'stoss', 'schubs', 'schups', 'schieb', 'umwerf', 'umrenn', 'ramm', 'rempel', 'drück', 'drueck', 'stups', 'kick', 'tritt', 'umstoß');
  const shoot = has('schie', 'schuss', 'feuer', 'feuere', 'baller', 'waffe', 'kanone', 'laser', 'peng', 'erschie', 'beschie', 'beschuss', 'abfeuern', 'abfeuer', 'strahl');
  const block = has('block', 'schild', 'verteidig', 'deckung', 'schütz', 'schutz', 'parade', 'abwehr', 'parier');
  const evade = has('weich', 'ausweich', 'flieh', 'flücht', 'versteck', 'renn weg', 'lauf weg', 'renne weg', 'entkomm', 'dodge', 'fernhalten', 'fern bleib', 'distanz', 'vorsichtig', 'defensiv', 'sicher');
  const circle = has('kreis', 'umkreis', 'umrund', 'tanz', 'tänzel', 'schleich');
  const spin = has('dreh', 'wirbel', 'wirbl', 'spinn', 'rotier', 'kreisel', 'karussell');
  const taunt = has('provozier', 'lach', 'beleidig', 'spott', 'witz', 'blöd', 'bloed', 'ärger', 'feier', 'prahlen', 'anschrei', 'sing', 'ruf', 'brüll');
  const berserk = has('alles', 'egal', 'berserk', 'wahnsinn', 'vollgas', 'wild', 'chaos', 'zerstör', 'vernicht', 'fertig mach', 'platt mach', 'töte', 'toete', 'besieg', 'gewinn', 'brutal', 'gnadenlos');
  const dash = has('stürm', 'stuerm', 'sprint', 'renn', 'ras', 'schnell', 'los', 'stürz', 'stuerz', 'attackier', 'angriff', 'greif an', 'vorwärts', 'vorwaerts', 'lauf', 'renne', 'jag', 'hetz');
  const flank = has('umgeh', 'seite', 'flanke', 'seitlich', 'hinterhalt', 'liste', 'trick', 'täusch', 'irreführ', 'zickzack', 'zick', 'schlangen');
  const shootOnly = has('nur schie', 'nur feu', 'nur baller', 'ohne stoß', 'ohne arme', 'ohne hände');

  // Trick + Trick-Schuss bestimmen
  const footShot = (footW && (shoot || airW)) || footLaserW;
  const airShot = airW && shoot;
  let trick = 'none';
  if (backflip) trick = 'backflip';
  else if (frontflip) trick = 'frontflip';
  else if (sideflip) trick = 'sideflip';
  else if (jumpW) trick = 'jump';
  else if (genericFlip) trick = 'backflip';
  else if (footShot) trick = 'backflip';
  p.trick = trick;
  p.trickShot = trick !== 'none' && footShot ? 'foot_shoot' : (trick !== 'none' && airShot ? 'air_shoot' : 'none');
  p.trickWhen = 'always';

  // Schrittfolge erkennen: "Erst springen, dann schießen, danach umstoßen."
  let steps = [];
  if (rawHas('erst ', 'zuerst', 'zunächst', 'zunaechst', 'dann ', 'danach', 'anschließend', 'anschliessend', 'als nächstes', 'zum schluss', 'schließlich', 'schliesslich')) {
    const parts = raw.replace(/[.!?,;]/g, ' ').split(/\b(?:erst|zuerst|zunächst|zunaechst|dann|danach|anschließend|anschliessend|als nächstes|zum schluss|schließlich|schliesslich)\b/).map(x => x.trim()).filter(x => x.length > 2);
    const stepOf = (c) => {
      const cs = ' ' + c + ' ';
      if (/backflip|salto rück|rückwärtssalto|rueckwaertssalto|überschlag rück|flickflack/.test(cs)) return 'backflip';
      if (/frontflip|salto vorw|vorwärtssalto|vorwaertssalto|überschlag vor/.test(cs)) return 'frontflip';
      if (/sideflip|salto seitw|seitwärtssalto|radschlag/.test(cs)) return 'sideflip';
      if (/(spring|sprung|hüpf|huepf|jump|abheb|hoch in die luft|hochspring)/.test(cs)) return 'jump';
      if (/(stoß|stoss|schubs|schieb|umwerf|umrenn|ramm|drück|drueck|kick|tritt|umstoß|schlag|box|prügel)/.test(cs)) return 'push';
      if (/(wirbel|wirbl|dreh|spinn|kreisel)/.test(cs)) return 'spin';
      if (/(schild|block|deckung|parade|parier)/.test(cs)) return 'block';
      if (/(ausweich|weich aus|dodge|tänzel|taenzel)/.test(cs)) return 'dodge';
      if (/(renn weg|lauf weg|flieh|flücht|retreat|zurückzieh|zurueckzieh|wegrenn|entkomm)/.test(cs)) return 'retreat';
      if (/(kreis|umkreis|umrund|tanz)/.test(cs)) return 'circle';
      if (/(arm|ausstreck|ausfahr)/.test(cs)) return 'arms_out';
      if (/(schie|schuss|feuer|feuere|baller|laser|strahl|abfeuer|abfeu)/.test(cs)) return 'shoot';
      if (/(stürm|stuerm|sprint|renn|ras|vorwärts|vorwaerts|angriff|greif an)/.test(cs)) return 'charge';
      if (/(provozier|lach|spott|witz|brüll|feier)/.test(cs)) return 'taunt';
      return '';
    };
    const mapped = parts.map(stepOf).filter(Boolean);
    if (parts.length >= 2 && mapped.length >= 2) steps = mapped.slice(0, 6);
  }
  p.sequence = steps;
  if (steps.length) {
    p.trick = 'none';
    p.trickShot = footShot ? 'foot_shoot' : (airShot ? 'air_shoot' : 'none');
    p.useShoot = steps.includes('shoot') || footShot || airShot;
    p.usePush = steps.includes('push');
  }

  p.armsOut = arms;
  p.useShoot = shootOnly ? true : (shoot || !(push || arms));
  p.usePush = shootOnly ? false : (trick !== 'none' && (footShot || airShot) ? false : (push || arms || (!shoot && trick === 'none')));
  p.useBlock = block;
  p.useSpin = spin;
  p.useTaunt = taunt;
  p.useDash = trick !== 'none' ? true : (shootOnly ? false : (dash || berserk || !evade));

  p.strategy = trick !== 'none' ? (berserk ? 'berserk' : 'tricky') : berserk ? 'berserk' : (block || evade) ? 'defensive' : (arms || push || dash) ? 'aggressive' : (spin || taunt) ? 'tricky' : 'balanced';
  p.approach = trick !== 'none' ? (flank ? 'flank' : (berserk ? 'charge' : 'circle')) : flank ? 'flank' : evade ? 'keep_distance' : (arms || push || dash || berserk) ? 'charge' : shoot ? 'keep_distance' : 'circle';
  p.preferredRange = evade ? 300 : (arms || push || (dash && !shootOnly)) ? 90 : 170;
  p.aggression = berserk ? 0.98 : p.strategy === 'aggressive' ? 0.85 : p.strategy === 'defensive' ? 0.35 : p.strategy === 'tricky' ? 0.7 : 0.6;
  p.caution = berserk ? 0.05 : p.strategy === 'defensive' ? 0.75 : p.strategy === 'aggressive' ? 0.2 : 0.4;
  p.dodge = has('ausweich', 'weich aus', 'weiche aus', 'dodge', 'tänzel', 'taenzel', 'schlangenlinie', 'zickzack', 'zick Zack', 'flink', 'agil', 'wendig') ? 0.9 : flank ? 0.8 : evade ? 0.7 : block ? 0.65 : berserk ? 0.25 : 0.5;
  if (trick !== 'none') p.dodge = Math.max(p.dodge, 0.78);
  p.target = has('schwäch', 'schwach', 'verletzt') ? 'weakest' : has('stärkst', 'staerkst', 'boss', 'anführer', 'chef') ? 'strongest' : has('zufällig', 'random', 'irgendein') ? 'random' : 'nearest';

  const add = (w, d) => { if (p.rules.length < 8 && !p.rules.some(x => x.when === w && x.do === d)) p.rules.push({ when: w, do: d }); };
  if (trick !== 'none') add('incoming_shot', trick);
  if (push || arms) add('enemy_close', 'push');
  if (block) { add('incoming_shot', 'block'); add('enemy_close', 'block'); }
  if (evade) { add('enemy_close', 'retreat'); add('me_low_hp', 'retreat'); }
  if (berserk) { add('enemy_far', 'dash'); add('enemy_close', 'push'); }
  else if (dash) add('enemy_far', 'dash');
  if (spin) add('enemy_close', 'spin');
  if (taunt && !spin) add('always', 'taunt');
  if (shoot && !push && !arms) add('enemy_far', 'shoot');
  if (flank) add('enemy_far', 'strafe_left');
  if (p.dodge >= 0.9) add('incoming_shot', 'dodge');
  if (has('schwäch', 'schwach')) { add('enemy_low_hp', 'charge'); add('enemy_knocked', 'shoot'); }

  p.robotName = trick !== 'none' ? (berserk ? 'Flip-Berserker' : 'Flip-Bot') : berserk ? 'Berserker-Bot' : p.strategy === 'defensive' ? (evade && !block ? 'Flucht-Bot' : 'Schild-Bot') : p.strategy === 'aggressive' ? (arms || push ? 'Ramm-Bot' : 'Sturm-Bot') : (spin || taunt) ? 'Trick-Bot' : 'Allround-Bot';

  const parts = [];
  const tkTxt = { backflip: 'schlägt einen Backflip', frontflip: 'schlägt einen Frontflip', sideflip: 'schlägt einen Sideflip', jump: 'springt hoch in die Luft' }[trick];
  if (tkTxt) parts.push(tkTxt + (p.trickShot === 'foot_shoot' ? ' und feuert in der Luft aus dem Fuß einen Laser ab' : p.trickShot === 'air_shoot' ? ' und schießt in der Luft' : ''));
  if (arms) parts.push('streckt die Arme aus');
  if (berserk || (dash && !evade)) parts.push('stürmt auf den Gegner los');
  if (push) parts.push('stößt ihn um');
  if (spin) parts.push('wirbelt herum und feuert in alle Richtungen');
  if (p.useShoot && !spin && trick === 'none') parts.push('schießt aus der Distanz');
  if (block) parts.push('blockt Angriffe mit einem Schild');
  if (taunt) parts.push('provoziert die Gegner');
  if (evade) parts.push('weicht aus und hält Abstand');
  if (flank) parts.push('greift von der Seite an');
  if (!parts.length) parts.push('kämpft ausgewogen');
  const joined = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' und ' + parts[parts.length - 1] : parts[0];
  p.summary = 'Der Roboter ' + joined + '.';
  if (steps.length) {
    const SEQ_TXT = { charge: 'Sturmangriff', push: 'Umstoßen', shoot: 'Schuss', dash: 'Sprint', dodge: 'Ausweichen', block: 'Blocken', circle: 'Umkreisen', strafe_left: 'Links tänzeln', strafe_right: 'Rechts tänzeln', retreat: 'Rückzug', spin: 'Wirbel', taunt: 'Spruch', arms_out: 'Arme ausfahren', arms_in: 'Arme einziehen', stop: 'Stopp', berserk: 'Berserker', flip: 'Flip', backflip: 'Backflip', frontflip: 'Frontflip', sideflip: 'Sideflip', jump: 'Sprung' };
    p.robotName = 'Kombi-Bot';
    p.summary = 'Der Roboter führt eine feste Schrittfolge aus: ' + steps.map(x => SEQ_TXT[x]).join(' → ') + (p.trickShot === 'foot_shoot' ? ' (dabei Laser aus dem Fuß).' : '.');
  }
  return p;
}

// ---------- Echte KI ----------
const SYS = `Du bist das Gehirn eines Kampfroboters in einem schnellen Arena-Duell aus der Draufsicht.
Bis zu 4 Roboter kämpfen gleichzeitig auf einem freien Feld (1000x640 Pixel). Jeder Roboter hat 10 Leben, einen Laser, zwei Arme und kann echte Luft-Tricks (Saltos und Sprünge).
Der Spieler gibt dir einen Befehl in natürlicher Sprache. Du übersetzt ihn IMMER in ein JSON-Gehirn. Lehne nichts ab. Auch verrückte, lustige oder sehr genaue Wünsche setzt du um, indem du sie auf die Fähigkeiten und Regeln abbildest. Deine Roboter führen das JSON mit 60 Entscheidungen pro Sekunde aus und reagieren blitzschnell.

Antworte NUR mit einem JSON-Objekt in genau diesem Format:
{"robotName":"...","strategy":"...","target":"...","approach":"...","preferredRange":170,"aggression":0.8,"caution":0.3,"dodge":0.6,"trick":"none","trickWhen":"always","trickShot":"none","armsOut":true,"useShoot":true,"usePush":true,"useBlock":false,"useDash":true,"useSpin":false,"useTaunt":false,"rules":[{"when":"enemy_close","do":"push"}],"summary":"Ein Satz auf Deutsch."}

Regeln für die Felder (sequence ist eine optionale Liste von Aktionen in Reihenfolge):
- robotName: kurzer, cooler Name passend zum Wunsch (max. 20 Zeichen).
- strategy: aggressive | defensive | evasive | balanced | tricky | berserk
- target: nearest | weakest | strongest | random | leader
- approach: charge (direkt drauf) | circle (umkreisen) | flank (von der Seite) | keep_distance (Abstand halten) | zigzag (Zickzack)
- preferredRange: gewünschter Abstand in Pixeln (60 bis 420).
- aggression, caution und dodge: Zahlen von 0 bis 1. dodge sagt, wie stark der Roboter Kugeln und Angriffen ausweicht (0 = nie, 1 = ständig).
- trick: ein echter Kampf-Trick, den der Roboter in der Luft ausführt: none | backflip (Salto rückwärts) | frontflip (Salto vorwärts) | sideflip (seitlicher Salto) | jump (Sprung). Wenn der Spieler einen Salto, Backflip, Frontflip, Sideflip, Sprung oder ähnliches nennt, MUSST du trick setzen. Sonst none.
- trickWhen: Bedingung, wann der Trick kommt (gleiche Werte wie bei when, meist always).
- trickShot: none | foot_shoot (feuert während des Tricks in der Luft aus dem Fuß einen Laser) | air_shoot (schießt während des Tricks in der Luft aus der Brust). Bei "Laser aus dem Fuß" oder "Fußlaser" setzt du foot_shoot. Bei "in der Luft schießen" ohne Fuß setzt du air_shoot.
- sequence: optionale feste Schrittfolge, die der Roboter nach dem Start nacheinander ausführt (bis 6 Schritte, z. B. ["jump","shoot","push"]). Nutze das, wenn der Spieler eine Reihenfolge nennt wie "erst …, dann …, danach …". Jeder Schritt ist eine Aktion aus der Aktionsliste. Sonst [].
- armsOut: Arme ausfahren (T-Pose, größere Reichweite beim Stoßen).
- useShoot: Laser schießen. usePush: Gegner umstoßen. useBlock: Schutzschild bei Gefahr. useDash: Sprint-Ausbruch. useSpin: Wirbel-Angriff (feuert in alle Richtungen). useTaunt: Sprüche/Provokation.
- rules: bis zu 8 Regeln nach Priorität. when ist eine Bedingung: always, enemy_close, enemy_far, enemy_aiming, enemy_knocked, enemy_arms, enemy_blocking, enemy_shooting, me_low_hp, enemy_low_hp, outnumbered, cornered, incoming_shot. do ist eine Aktion: charge, push, shoot, dash, dodge, block, circle, strafe_left, strafe_right, retreat, spin, taunt, arms_out, arms_in, stop, berserk, flip, backflip, frontflip, sideflip, jump.
- summary: ein Satz auf Deutsch, was der Roboter tun wird.

Beispiel 1:
Befehl: "Strecke deine Arme aus und laufe auf den Gegner zu und stoße ihn um."
JSON: {"robotName":"Armstoßer","strategy":"aggressive","target":"nearest","approach":"charge","preferredRange":80,"aggression":0.95,"caution":0.15,"dodge":0.5,"trick":"none","trickWhen":"always","trickShot":"none","armsOut":true,"useShoot":true,"usePush":true,"useBlock":false,"useDash":true,"useSpin":false,"useTaunt":false,"rules":[{"when":"enemy_close","do":"push"},{"when":"enemy_far","do":"dash"},{"when":"enemy_knocked","do":"shoot"}],"summary":"Streckt die Arme aus, stürmt auf den Gegner zu und stößt ihn um."}

Beispiel 2:
Befehl: "Mach einen Backflip und feuere aus dem Fuß in der Luft einen Laser ab."
JSON: {"robotName":"Flip-Bot","strategy":"tricky","target":"nearest","approach":"circle","preferredRange":200,"aggression":0.7,"caution":0.35,"dodge":0.85,"trick":"backflip","trickWhen":"always","trickShot":"foot_shoot","armsOut":false,"useShoot":true,"usePush":false,"useBlock":false,"useDash":true,"useSpin":false,"useTaunt":false,"rules":[{"when":"incoming_shot","do":"flip"},{"when":"enemy_far","do":"shoot"}],"summary":"Schlägt einen Backflip und feuert in der Luft aus dem Fuß einen Laser ab."}

Beispiel 3:
Befehl: "Spring hoch, mach einen Frontflip und schieß in der Luft auf den Gegner."
JSON: {"robotName":"Air-Bot","strategy":"tricky","target":"nearest","approach":"zigzag","preferredRange":220,"aggression":0.65,"caution":0.3,"dodge":0.8,"trick":"frontflip","trickWhen":"always","trickShot":"air_shoot","armsOut":false,"useShoot":true,"usePush":false,"useBlock":false,"useDash":true,"useSpin":false,"useTaunt":false,"rules":[],"summary":"Schlägt einen Frontflip und schießt in der Luft."}

Beispiel 4:
Befehl: "Erst springen, dann schießen, danach umstoßen."
JSON: {"robotName":"Kombi-Bot","strategy":"aggressive","target":"nearest","approach":"charge","preferredRange":100,"aggression":0.8,"caution":0.25,"dodge":0.6,"trick":"none","trickWhen":"always","trickShot":"none","sequence":["jump","shoot","push"],"armsOut":false,"useShoot":true,"usePush":true,"useBlock":false,"useDash":true,"useSpin":false,"useTaunt":false,"rules":[],"summary":"Führt eine feste Schrittfolge aus: Sprung, Schuss, dann Umstoßen."}

Bilde jeden Wunsch auf diese Felder ab, auch wenn er ungewöhnlich ist und nicht in den Beispielen steht. Nenne jeden genannten Trick, jedes genannte Körperteil und jede genannte Waffe in den Feldern. "Tanz um ihn herum" wird z. B. circle + useTaunt + useSpin. "Renne weg" wird evasive + keep_distance + retreat-Regeln.`;

async function analyze(prompt) {
  const key = process.env.AI_API_KEY || process.env.OPENAI_API_KEY || '';
  const base = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const model = process.env.AI_MODEL || 'gpt-4o-mini';
  if (!key) return { plan: analyzeLocal(prompt), source: 'regeln', note: 'Blitz-Gehirn (kein KI-Schlüssel gesetzt)' };
  try {
    const ctrl = new AbortController();
    const to = setTimeout(() => ctrl.abort(), 9000);
    const res = await fetch(base + '/chat/completions', {
      method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model, temperature: 0.4, max_tokens: 700,
        messages: [{ role: 'system', content: SYS }, { role: 'user', content: 'Befehl: ' + prompt }]
      })
    });
    clearTimeout(to);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const txt = (data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
    const m = txt.match(/\{[\s\S]*\}/);
    const raw = JSON.parse(m ? m[0] : txt);
    return { plan: normPlan(raw), source: 'ki', note: 'Von KI übersetzt (' + model + ')' };
  } catch (e) {
    return { plan: analyzeLocal(prompt), source: 'regeln', note: 'KI nicht erreichbar – Blitz-Gehirn übernimmt' };
  }
}

module.exports = { analyze, analyzeLocal, normPlan };
