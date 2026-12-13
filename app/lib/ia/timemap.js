// Conversion entre le temps de la vidéo montée (« out ») et le temps du rush (« src »),
// d'après assets/timeline.json du moteur short-editing : keeps = [[srcDébut, srcFin, outDébut]], speed.
const EPS = 1e-6;

function outToSrc(tl, t) {
  if (!tl || !Array.isArray(tl.keeps) || !(t >= 0)) return null;
  const sp = tl.speed || 1;
  for (const [s0, s1, o0] of tl.keeps) {
    const o1 = o0 + (s1 - s0) / sp;
    if (t >= o0 - EPS && t <= o1 + EPS) return s0 + (t - o0) * sp;
  }
  return null;
}

function srcToOut(tl, s) {
  if (!tl || !Array.isArray(tl.keeps) || typeof s !== 'number') return null;
  const sp = tl.speed || 1;
  for (const [s0, s1, o0] of tl.keeps) if (s >= s0 - EPS && s <= s1 + EPS) return o0 + (s - s0) / sp;
  return null;
}

// Durée de la vidéo montée.
function outDuration(tl) {
  if (!tl) return 0;
  if (tl.duration) return tl.duration;
  const sp = tl.speed || 1;
  return Math.max(0, ...tl.keeps.map(([s0, s1, o0]) => o0 + (s1 - s0) / sp));
}

module.exports = { outToSrc, srcToOut, outDuration };
