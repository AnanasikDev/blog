// Taallab — sound. Human recordings first (Wiktionary via Wikimedia Commons, Tatoeba), loaded from those sites
// only after you allow it; otherwise the browser's own Dutch voice (quality depends on your system).

const COMMONS = 'https://upload.wikimedia.org/wikipedia/commons/';
export const commonsMp3 = (path) => {
  const p = path.replace(/^BE\|/, '');
  const file = p.split('/').pop();
  return `${COMMONS}transcoded/${p}/${file}.mp3`;
};
export const commonsOgg = (path) => COMMONS + path.replace(/^BE\|/, '');
export const tatoebaAudio = (audioId) => `https://tatoeba.org/audio/download/${audioId}`;
export const EXTERNAL_HOSTS = ['upload.wikimedia.org (Wikimedia Commons)', 'tatoeba.org'];

let voices = [];
function loadVoices() {
  if (!('speechSynthesis' in window)) return [];
  voices = speechSynthesis.getVoices().filter((v) => /^nl([-_]|$)/i.test(v.lang));
  return voices;
}
if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

export const dutchVoices = () => (voices.length ? voices : loadVoices());
export const hasTts = () => 'speechSynthesis' in window;

let current = null; // the playing HTMLAudioElement

export function stop() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  if (current) { current.pause(); current = null; }
}

// Speaks Dutch text with the browser voice. Resolves when done (or at once when there is no voice).
export function speak(text, { rate = 1, voice = '', volume = 1, onBoundary = null } = {}) {
  return new Promise((resolve) => {
    if (!hasTts()) return resolve(false);
    stop();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'nl-NL';
    const vs = dutchVoices();
    const v = vs.find((x) => x.name === voice) || vs.find((x) => /nl-NL/i.test(x.lang)) || vs[0];
    if (v) u.voice = v;
    u.rate = rate;
    u.volume = Math.max(0, Math.min(1, volume));
    if (onBoundary) u.onboundary = onBoundary;
    // some systems never fire end or error (no voice installed): give up after a generous time for the text
    const guard = setTimeout(() => resolve(false), 4000 + (text.length * 140) / Math.max(0.3, rate));
    u.onend = () => { clearTimeout(guard); resolve(true); };
    u.onerror = () => { clearTimeout(guard); resolve(false); };
    speechSynthesis.speak(u);
  });
}

export function playUrl(url, { rate = 1, volume = 1 } = {}) {
  stop();
  return new Promise((resolve) => {
    const a = new Audio(url);
    a.playbackRate = rate;
    a.volume = Math.max(0, Math.min(1, volume));
    a.preservesPitch = true;
    current = a;
    a.onended = () => resolve(true);
    a.onerror = () => resolve(false);
    a.play().catch(() => resolve(false));
  });
}

export function playBlob(blob, opts) {
  const url = URL.createObjectURL(blob);
  return playUrl(url, opts).finally(() => setTimeout(() => URL.revokeObjectURL(url), 1000));
}
