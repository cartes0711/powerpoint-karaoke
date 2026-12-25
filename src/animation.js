// Spielt PowerPoint-Animationen einer Folie ab: Eingang, Ausgang, Hervorhebung und Bewegungspfade.
const all = (node, name) => Array.from(node?.getElementsByTagNameNS('*', name) || []);
const child = (node, name) => {
  for (let n = node?.firstElementChild; n; n = n.nextElementSibling) if (n.localName === name) return n;
  return null;
};
const kids = (node) => Array.from(child(node, 'childTnLst')?.children || []);
const ms = (v, fallback = 0) => (/^\d+$/.test(v || '') ? Number(v) : fallback);
const delayOf = (cTn) => ms(child(child(cTn, 'stCondLst'), 'cond')?.getAttribute('delay'));

function readEffect(cTn, start) {
  const spTgt = all(cTn, 'spTgt')[0];
  if (!spTgt) return null;
  const range = all(spTgt, 'pRg')[0];
  let dur = 0;
  for (const c of all(cTn, 'cTn')) dur = Math.max(dur, delayOf(c) + ms(c.getAttribute('dur')));
  const scale = child(all(cTn, 'animScale')[0], 'by') || child(all(cTn, 'animScale')[0], 'to');
  return {
    target: spTgt.getAttribute('spid'),
    from: range ? Number(range.getAttribute('st')) : null,
    to: range ? Number(range.getAttribute('end')) : null,
    kind: cTn.getAttribute('presetClass'),
    preset: Number(cTn.getAttribute('presetID')),
    direction: Number(cTn.getAttribute('presetSubtype')),
    start,
    dur: Math.min(dur, 8000),
    // Hin und zurück, etwa beim Pulsieren: Am Ende ist alles wie vorher.
    returns: cTn.getAttribute('autoRev') === '1' || all(cTn, 'cTn').some((c) => c.getAttribute('autoRev') === '1'),
    path: all(cTn, 'animMotion')[0]?.getAttribute('path') || null,
    turn: Number(all(cTn, 'animRot')[0]?.getAttribute('by') || 0) / 60000,
    scale: scale ? [Number(scale.getAttribute('x')) / 1e5, Number(scale.getAttribute('y')) / 1e5] : null,
  };
}

// Liefert die Klickschritte. `auto` beginnt ohne Klick, sobald die Folie erscheint.
export function parseTimeline(xml) {
  const empty = { steps: [], auto: false };
  if (!xml?.includes('presetClass')) return empty;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const main = all(doc, 'cTn').find((c) => c.getAttribute('nodeType') === 'mainSeq');
  const steps = [];
  let auto = false;
  for (const click of kids(main)) {
    const effects = [];
    let first = null;
    for (const group of kids(child(click, 'cTn'))) {
      const groupTn = child(group, 'cTn');
      for (const par of kids(groupTn)) {
        const cTn = child(par, 'cTn');
        if (!cTn?.hasAttribute('presetClass')) continue;
        first ??= cTn.getAttribute('nodeType');
        const effect = readEffect(cTn, delayOf(groupTn) + delayOf(cTn));
        if (effect && ['entr', 'exit', 'emph', 'path'].includes(effect.kind)) effects.push(effect);
      }
    }
    if (!effects.length) continue;
    if (!steps.length && first !== 'clickEffect') auto = true;
    steps.push(effects);
  }
  return { steps, auto };
}

// "M 0 0 L 0.25 0.1 C ... E" als Punkte in Anteilen der Foliengröße.
export function parsePath(path) {
  const tokens = path.match(/[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
  const points = [];
  let cur = [0, 0];
  let i = 0;
  let cmd = '';
  const num = () => Number(tokens[i++]);
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i])) cmd = tokens[i++];
    const rel = cmd === cmd.toLowerCase();
    const read = () => {
      const p = [num(), num()];
      return rel ? [p[0] + cur[0], p[1] + cur[1]] : p;
    };
    if (/[ml]/i.test(cmd)) points.push((cur = read()));
    else if (/c/i.test(cmd)) {
      const [a, b, c, d] = [cur, read(), read(), read()];
      for (let t = 0.125; t <= 1; t += 0.125) {
        const u = 1 - t;
        points.push([0, 1].map((k) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]));
      }
      cur = d;
    } else if (/z/i.test(cmd)) {
      if (points.length) points.push((cur = points[0]));
      cmd = 'E';
    } else break;
  }
  return points.some((p) => p.some(Number.isNaN)) ? [] : points;
}

// Richtungen in PowerPoint: 1 oben, 2 rechts, 4 unten, 8 links; Ecken sind Summen davon.
const side = (d) => [(d & 2 ? 1 : 0) - (d & 8 ? 1 : 0), (d & 4 ? 1 : 0) - (d & 1 ? 1 : 0)];

// Bild des Elements im Moment "unsichtbar" für Eingang und Ausgang.
function hiddenLook({ preset, direction }, w, h) {
  const [dx, dy] = side(direction);
  const open = 'inset(-20% -20% -20% -20%)';
  switch (preset) {
    case 2: // Hineinfliegen
    case 7: // Hineinkriechen
      return [{ translate: `${dx * w}px ${(dx || dy ? dy : 1) * h}px` }, { translate: '0px 0px' }];
    case 22: // Wischen
      return [{ clipPath: `inset(${dy > 0 ? 100 : -20}% ${dx < 0 ? 100 : -20}% ${dy < 0 ? 100 : -20}% ${dx > 0 ? 100 : -20}%)` }, { clipPath: open }];
    case 3: // Jalousie
    case 16: // Teilen
      return [{ clipPath: direction === 10 || direction === 21 || direction === 26 || direction === 42 ? 'inset(50% -20% 50% -20%)' : 'inset(-20% 50% -20% 50%)' }, { clipPath: open }];
    case 6: // Kreis
      return [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(100% at 50% 50%)' }];
    case 17:
    case 23:
    case 53: // Zoom
      return [{ scale: '0.01', opacity: 0 }, { scale: '1', opacity: 1 }];
    case 26: // Springen
    case 42: // Aufsteigen
      return [{ translate: `0px ${h * 0.1}px`, opacity: 0 }, { translate: '0px 0px', opacity: 1 }];
    case 47: // Absteigen
      return [{ translate: `0px ${-h * 0.1}px`, opacity: 0 }, { translate: '0px 0px', opacity: 1 }];
    default: // Verblassen; auch Ersatz für seltene Effekte
      return [{ opacity: 0 }, { opacity: 1 }];
  }
}

const REST = { hidden: false, x: 0, y: 0, turn: 0, sx: 1, sy: 1 };

export class SlideShow {
  constructor(root, { steps, auto }, width, height) {
    Object.assign(this, { root, width, height, done: 0, running: [] });
    // Nur Effekte, deren Ziel die Anzeige auch wirklich gezeichnet hat; leere Klicks entfallen.
    const drawn = steps.map((s) => s.flatMap((e) => this.#find(e).map((el) => ({ ...e, el }))));
    this.auto = auto && drawn[0].length > 0;
    this.steps = drawn.filter((s) => s.length);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.still = true;
    this.#settle();
  }
  get canPlay() {
    return this.done < this.steps.length;
  }
  get canUndo() {
    return this.done > (this.auto ? 1 : 0);
  }
  #find({ target, from, to }) {
    const shapes = Array.from(this.root.querySelectorAll(`[data-spid="${CSS.escape(target)}"]`));
    if (from === null) return shapes;
    return shapes.flatMap((s) => Array.from(s.querySelectorAll('[data-absatz]')).filter((p) => +p.dataset.absatz >= from && +p.dataset.absatz <= to));
  }
  // Zustand nach den ersten `count` Schritten.
  #states(count) {
    const states = new Map();
    this.steps.forEach((step, i) => {
      for (const e of step) {
        // Was zuerst einen Eingangseffekt hat, ist anfangs unsichtbar.
        if (!states.has(e.el)) states.set(e.el, { ...REST, hidden: e.kind === 'entr' });
        if (i >= count) continue;
        const s = states.get(e.el);
        if (e.kind === 'entr') s.hidden = false;
        if (e.kind === 'exit') s.hidden = true;
        if (e.returns) continue;
        if (e.kind === 'emph') {
          s.turn += e.turn;
          if (e.scale) (s.sx *= e.scale[0]), (s.sy *= e.scale[1]);
        }
        const end = e.kind === 'path' && e.path ? parsePath(e.path).at(-1) : null;
        if (end) (s.x += end[0] * this.width), (s.y += end[1] * this.height);
      }
    });
    return states;
  }
  #settle() {
    for (const [el, s] of this.#states(this.done)) {
      el.style.visibility = s.hidden ? 'hidden' : '';
      el.style.translate = s.x || s.y ? `${s.x}px ${s.y}px` : '';
      el.style.rotate = s.turn ? `${s.turn}deg` : '';
      el.style.scale = s.sx !== 1 || s.sy !== 1 ? `${s.sx} ${s.sy}` : '';
    }
  }
  finish() {
    for (const a of this.running) a.cancel();
    this.running = [];
  }
  begin() {
    if (this.auto) this.play();
  }
  jumpToEnd() {
    this.done = this.steps.length;
    this.#settle();
  }
  undo() {
    if (!this.canUndo) return false;
    this.finish();
    this.done--;
    this.#settle();
    return true;
  }
  play() {
    if (!this.canPlay) return false;
    this.finish();
    const before = this.#states(this.done);
    const step = this.steps[this.done++];
    this.#settle();
    if (!this.still) for (const e of step) this.#animate(e, before.get(e.el));
    return true;
  }
  #animate(e, s) {
    let frames = null;
    if (e.kind === 'entr' || e.kind === 'exit') {
      const instant = e.preset === 1 || !e.dur;
      frames = instant ? [{ opacity: 0 }, { opacity: 0 }] : hiddenLook(e, this.width, this.height);
      if (e.kind === 'exit') frames = instant ? [{ opacity: 1 }, { opacity: 1 }] : frames.reverse();
      frames = frames.map((f) => ({ ...f, visibility: 'visible' }));
      if (instant) e = { ...e, dur: 1 };
    } else if (e.kind === 'path' && e.path) {
      const points = parsePath(e.path);
      if (points.length > 1) frames = points.map(([x, y]) => ({ translate: `${s.x + x * this.width}px ${s.y + y * this.height}px` }));
    } else if (e.kind === 'emph' && (e.turn || e.scale)) {
      const [kx, ky] = e.scale || [1, 1];
      frames = [
        { rotate: `${s.turn}deg`, scale: `${s.sx} ${s.sy}` },
        { rotate: `${s.turn + e.turn}deg`, scale: `${s.sx * kx} ${s.sy * ky}` },
      ];
    }
    if (!frames || !e.dur) return;
    const loops = e.returns && e.kind !== 'entr' && e.kind !== 'exit' ? { iterations: 2, direction: 'alternate' } : {};
    this.running.push(e.el.animate(frames, { duration: e.dur, delay: e.start, fill: 'backwards', easing: 'ease-out', ...loops }));
  }
}
