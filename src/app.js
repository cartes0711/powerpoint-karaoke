import { PptxViewer, RECOMMENDED_ZIP_LIMITS, parseZipLazyMedia, buildPresentation } from '@aiden0z/pptx-renderer';
import { parseTimeline, SlideShow } from './animation.js';
import { isPdf, openPdf } from './pdf.js';
import { nextDeck, markPlayed, NetworkError, inPreview } from './zenodo.js';

const ROUND_MS = 6 * 60 * 1000;
const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const stage = $('stage');
const frame = $('frame');
const slideBox = $('slide');

let viewer, pdf, handle, slideShow, slides = [], timelines = [], pos = 0, deck;
let slideSize = null; // Maße der gezeigten Folie: { width, height }
let endsAt = 0, ticker, search, wakeLock, audio, hideTimer;
let turned = null; // null = Gerätelage, sonst 'landscape' oder 'portrait'
let fill = false;

const show = (name) => (document.body.dataset.screen = name);

/* ---------- Vollbild und Ausrichtung ---------- */
const canFullscreen = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
const isFullscreen = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
const installed = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || navigator.standalone === true;

async function enterFullscreen() {
  if (!canFullscreen || isFullscreen()) return;
  try {
    await (root.requestFullscreen ? root.requestFullscreen({ navigationUI: 'hide' }) : root.webkitRequestFullscreen());
  } catch {
    /* Abgelehnt: Die App füllt weiterhin das ganze Fenster. */
  }
}
function leaveFullscreen() {
  if (isFullscreen()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
}

function layout() {
  const { width, height } = stage.getBoundingClientRect();
  if (!width || !height) return;
  const natural = width >= height ? 'landscape' : 'portrait';
  const rotated = turned !== null && turned !== natural;
  const w = rotated ? height : width;
  const h = rotated ? width : height;
  frame.style.width = `${w}px`;
  frame.style.height = `${h}px`;
  frame.style.transform = rotated ? `translate(${width}px, 0) rotate(90deg)` : 'none';
  const shape = w >= h ? 'landscape' : 'portrait';
  let bottom = h / 2; // Unterkante der Folie: Hochkant sitzt dort das Zeitband.
  let slideTop = h / 2;
  frame.dataset.shape = shape;
  frame.dataset.rotated = rotated;
  $('turn').textContent = shape === 'portrait' ? 'Querformat' : 'Hochformat';
  if (slideSize) {
    const sx = w / slideSize.width;
    const sy = h / slideSize.height;
    const scale = fill && shape === 'landscape' ? Math.max(sx, sy) : Math.min(sx, sy);
    slideBox.style.width = `${slideSize.width}px`;
    slideBox.style.height = `${slideSize.height}px`;
    slideTop = (h - slideSize.height * scale) / 2;
    bottom = h - slideTop;
    slideBox.style.transform = `translate(${(w - slideSize.width * scale) / 2}px, ${(h - slideSize.height * scale) / 2}px) scale(${scale})`;
  }
  frame.style.setProperty('--slide-top', `${slideTop}px`);
  frame.style.setProperty('--slide-bottom', `${bottom}px`);
}

async function toggleTurn() {
  if (turned) {
    turned = null;
    screen.orientation?.unlock?.();
    return layout();
  }
  turned = frame.dataset.shape === 'portrait' ? 'landscape' : 'portrait';
  await enterFullscreen();
  try {
    await screen.orientation.lock(turned);
  } catch {
    /* Sperren nicht möglich (z. B. Safari): layout() dreht die Fläche selbst. */
  }
  layout();
}

/* ---------- Ton und Bildschirmsperre ---------- */
function unlockAudio() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
  } catch {
    /* Ohne Ton bleibt die sichtbare Meldung. */
  }
}
async function gong() {
  if (!audio) return;
  try {
    await audio.resume();
  } catch {
    return;
  }
  [0, 0.45, 0.9].forEach((delay, i) => {
    const t = audio.currentTime + delay;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = 'triangle';
    osc.frequency.value = i === 2 ? 440 : 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.6, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + (i === 2 ? 1.4 : 0.35));
    osc.connect(gain).connect(audio.destination);
    osc.start(t);
    osc.stop(t + 1.5);
  });
}
async function keepAwake() {
  try {
    wakeLock = await navigator.wakeLock.request('screen');
  } catch {
    wakeLock = null;
  }
}

/* ---------- Countdown ---------- */
function tick() {
  const left = Math.max(0, endsAt - Date.now());
  const s = Math.ceil(left / 1000);
  $('timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('band').classList.toggle('urgent', s <= 30);
  const done = 1 - left / ROUND_MS;
  $('band').style.setProperty('--done', done);
  $('band').classList.toggle('late', done > 0.7); // Uhr wechselt auf die linke Seite des Balls
  if (left === 0) {
    clearInterval(ticker);
    gong();
    wakeLock?.release?.();
    $('rest').hidden = $('next').disabled; // schon auf der letzten Folie
    show('over');
    $('again').focus({ preventScroll: true });
  }
}
function startTimer() {
  clearInterval(ticker);
  endsAt = Date.now() + ROUND_MS;
  tick();
  ticker = setInterval(tick, 200);
}

/* ---------- Folien ---------- */
// `built`: Folie gleich im Endzustand zeigen (beim Zurückblättern).
function render(index, built = false) {
  if (pdf) return renderPage(index);
  const box = document.createElement('div');
  const next = viewer.renderSlideToContainer(slides[index], box);
  if (!next) throw new Error('Folie nicht darstellbar');
  slideShow?.finish();
  handle?.dispose();
  handle = next;
  slideBox.replaceChildren(box);
  slideShow = new SlideShow(box, timelines[index], viewer.slideWidth, viewer.slideHeight);
  if (built) slideShow.jumpToEnd();
  else if (document.body.dataset.screen === 'play') slideShow.begin(); // vorher wartet die Folie auf „Start“
  setPosition(index);
}
function setPosition(index) {
  pos = index;
  $('count').textContent = `${pos + 1} / ${slides.length}`;
  updateButtons();
}
// PDF-Seiten entstehen nebenbei. Wer schnell weiterblättert, bekommt nur die zuletzt gewählte Seite.
async function renderPage(index) {
  const source = pdf;
  setPosition(index);
  let result;
  try {
    result = await source.page(index);
  } catch (e) {
    if (source !== pdf || index !== pos) return; // inzwischen weitergeblättert oder beendet
    throw e;
  }
  if (source !== pdf || index !== pos) return;
  const { canvas, width, height } = result;
  slideSize = { width, height };
  slideBox.replaceChildren(canvas);
  layout();
}
function updateButtons() {
  $('prev').disabled = pos === 0 && !slideShow?.canUndo;
  $('next').disabled = pos === slides.length - 1 && !slideShow?.canPlay;
}
function go(step) {
  if (document.body.dataset.screen !== 'play') return;
  const target = pos + step;
  if (step > 0 ? slideShow?.play() : slideShow?.undo()) updateButtons();
  else if (target >= 0 && target < slides.length) {
    // Eine einzelne defekte Folie soll die Runde nicht beenden.
    try {
      render(target, step < 0)?.catch((e) => console.error(e));
    } catch (e) {
      console.error(e);
    }
  }
  wake();
}
// Nach Ablauf der Zeit: ohne Uhr weiterblättern, bis jemand auf „Ende“ tippt.
function setReview(on) {
  frame.classList.toggle('review', on);
  $('quit').textContent = on ? 'Ende' : 'Beenden';
}
function reviewRest() {
  setReview(true);
  show('play');
  layout();
  keepAwake();
  wake();
}
function closeDeck() {
  slideShow?.finish();
  handle?.dispose();
  viewer?.destroy();
  pdf?.destroy();
  handle = viewer = pdf = slideShow = slideSize = null;
  slideBox.replaceChildren();
}
async function openDeck(candidate) {
  closeDeck();
  if (isPdf(candidate.buffer)) {
    pdf = await openPdf(candidate.buffer);
    slides = [...Array(pdf.count).keys()];
    return render(0);
  }
  const files = await parseZipLazyMedia(candidate.buffer, RECOMMENDED_ZIP_LIMITS);
  const presentation = buildPresentation(files, { lazySlides: true });
  viewer = new PptxViewer(document.createElement('div'), { externalMedia: 'block', pdfjs: false });
  viewer.load(presentation);
  slideSize = { width: viewer.slideWidth, height: viewer.slideHeight };
  const visible = presentation.slides.filter((s) => !s.hidden);
  timelines = visible.map((s) => parseTimeline(files.slides.get(s.slidePath)));
  slides = presentation.slides.map((s, i) => (s.hidden ? -1 : i)).filter((i) => i >= 0);
  render(0);
  await Promise.race([handle.ready, new Promise((r) => setTimeout(r, 4000))]);
}

function credit(d) {
  $('source').href = d.page;
  $('source').textContent = d.title;
  $('credit').textContent = [d.authors, d.license.toUpperCase()].filter(Boolean).join(' · ');
}

// Vorschaufenster (z. B. in Chat-Apps) verbieten oft jeden Internetzugriff.
let blocked = false;
document.addEventListener('securitypolicyviolation', (e) => {
  if (/^https:\/\/(zenodo|upload\.wikimedia)\.org/.test(e.blockedURI)) blocked = true;
});
function explain(e) {
  if (blocked || inPreview) return 'Dieses Vorschaufenster lässt die Online-Suche nicht zu. Lade die Datei über das Pfeil-Symbol herunter und öffne sie in Safari oder Chrome.';
  if (navigator.onLine === false) return 'Du bist offline. Die App braucht Internet für die Suche.';
  if (e instanceof NetworkError) return `${e.source} ist gerade nicht erreichbar. Prüfe deine Internetverbindung oder versuch es gleich noch einmal. (${e.message})`;
  return e.message;
}

async function newRound() {
  search?.abort();
  search = new AbortController();
  const { signal } = search;
  clearInterval(ticker);
  unlockAudio();
  enterFullscreen();
  $('status').textContent = '';
  show('loading');
  try {
    for (let attempt = 0; ; attempt++) {
      deck = await nextDeck(signal, (t) => ($('status').textContent = t));
      markPlayed(deck);
      try {
        await openDeck(deck);
        break;
      } catch (e) {
        console.error(e);
        if (attempt === 2) throw new Error('Diese Präsentationen ließen sich nicht anzeigen.');
      }
    }
    deck.buffer = null;
    if (signal.aborted) return closeDeck();
    credit(deck);
    show('ready');
    $('begin').focus({ preventScroll: true });
    keepAwake();
  } catch (e) {
    if (signal.aborted) return;
    console.error(e);
    $('error').textContent = explain(e);
    show('error');
  }
}
// Erst dieser Klick zeigt die erste Folie und startet die Uhr.
function beginRound() {
  if (document.body.dataset.screen !== 'ready') return;
  unlockAudio();
  enterFullscreen();
  setReview(false);
  show('play');
  layout();
  slideShow?.begin();
  updateButtons();
  startTimer();
  wake();
}
function quit() {
  search?.abort();
  clearInterval(ticker);
  wakeLock?.release?.();
  closeDeck();
  turned = null;
  screen.orientation?.unlock?.();
  leaveFullscreen();
  show('start');
}

/* ---------- Startbild: Ball hüpft über die Silben ---------- */
const syllables = [...document.querySelectorAll('#title span')];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
function dance(t) {
  requestAnimationFrame(dance);
  if (document.body.dataset.screen !== 'start') return;
  const n = syllables.length;
  const beat = calm.matches ? n : (t / 560) % (n + 3); // drei Schläge Pause am Ende
  const i = Math.min(n - 1, Math.floor(beat));
  const f = beat >= n ? 1 : beat - i;
  syllables.forEach((s, j) => (s.style.backgroundPosition = `${j < i ? 0 : j > i ? 100 : 100 - f * 100}% 0`));
  const box = frame.getBoundingClientRect();
  const over = (s) => {
    const r = s.getBoundingClientRect();
    return [r.left - box.left + r.width / 2, r.top - box.top];
  };
  const [x, y] = over(syllables[i]);
  const [nx, ny] = over(syllables[Math.min(n - 1, i + 1)]);
  const size = $('ball').offsetWidth;
  const hop = beat >= n ? 0 : Math.sin(f * Math.PI) * size;
  $('ball').style.transform = `translate(${x + (nx - x) * f - size / 2}px, ${Math.max(4, y + (ny - y) * f - size * 0.55 - hop)}px)`;
}
requestAnimationFrame(dance);

/* ---------- Bedienung ---------- */
function wake() {
  frame.classList.remove('idle');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => frame.classList.add('idle'), 3500);
}
let down = null;
$('touch').addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
$('touch').addEventListener('pointerup', (e) => {
  if (!down) return;
  // In der gedrehten Fläche entspricht "waagerecht" der senkrechten Bildschirmachse.
  const dx = frame.dataset.rotated === 'true' ? e.clientY - down.y : e.clientX - down.x;
  down = null;
  go(dx > 50 ? -1 : 1);
});
$('touch').addEventListener('pointercancel', () => (down = null));
stage.addEventListener('pointermove', wake);
$('prev').onclick = () => go(-1);
$('next').onclick = () => go(1);
$('turn').onclick = () => { toggleTurn(); wake(); };
$('fill').onclick = () => {
  fill = !fill;
  $('fill').textContent = fill ? 'Einpassen' : 'Füllen';
  layout();
  wake();
};
$('full').onclick = () => { isFullscreen() ? leaveFullscreen() : enterFullscreen(); wake(); };
$('quit').onclick = quit;
$('begin').onclick = beginRound;
$('cancel').onclick = quit;
$('cancel2').onclick = quit;
for (const id of ['go', 'again', 'retry']) $(id).onclick = newRound;
$('rest').onclick = reviewRest;
$('home').onclick = quit;
$('home2').onclick = quit;

// Nach einem Mausklick den Fokus lösen, damit die Leertaste wieder blättert.
$('show').addEventListener('click', (e) => e.detail && document.activeElement?.blur());

addEventListener('keydown', (e) => {
  if (document.body.dataset.screen !== 'play') return;
  const onButton = e.target instanceof HTMLButtonElement;
  if (['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) || (e.key === ' ' && !onButton)) go(1);
  else if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(e.key)) go(-1);
  else return;
  e.preventDefault();
});
for (const ev of ['fullscreenchange', 'webkitfullscreenchange'])
  document.addEventListener(ev, () => {
    $('full').textContent = isFullscreen() ? 'Vollbild aus' : 'Vollbild';
    if (!isFullscreen() && canFullscreen) turned = null;
    layout();
  });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && ['ready', 'play'].includes(document.body.dataset.screen)) keepAwake();
});
new ResizeObserver(layout).observe(stage);

$('full').hidden = !canFullscreen;
$('turn').hidden = !matchMedia('(any-pointer: coarse)').matches; // am Computer dreht niemand den Bildschirm
$('hint').hidden = canFullscreen || installed;
layout();
