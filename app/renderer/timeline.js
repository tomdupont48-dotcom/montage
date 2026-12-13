// Timeline sur canvas : graduation, vignettes, forme d'onde, mots, repères des notes.
// createTimeline(canvas, opts) → { setMedia, setTime, setNotes, setSelection, zoom, fit, on }
function createTimeline(canvas) {
  const ctx = canvas.getContext('2d');
  const handlers = { seek: [], select: [], noteclick: [] };
  const emit = (ev, v) => handlers[ev].forEach(f => f(v));

  let duration = 1, fps = 30, thumbs = null, sprite = null, waveform = [], words = [], notes = [];
  let time = 0, selection = null, selectedNote = null;
  let view = { start: 0, pps: 100 }; // pps = pixels par seconde
  let W = 0, H = 0, dpr = 1;
  const RULER = 24, THUMB = 58, WAVE = 46, WORDS = 28;

  const rows = () => {
    const r = { ruler: [0, RULER], thumbs: [RULER, RULER + THUMB], wave: [RULER + THUMB, RULER + THUMB + WAVE] };
    if (words.length) r.words = [r.wave[1], r.wave[1] + WORDS];
    return r;
  };

  const x2t = x => view.start + x / view.pps;
  const t2x = t => (t - view.start) * view.pps;
  const snap = t => Math.max(0, Math.min(duration, Math.round(t * fps) / fps));
  const minPps = () => Math.max(1, W) / duration;
  const clampView = () => {
    view.pps = Math.max(minPps(), Math.min(view.pps, fps * 40));
    const span = W / view.pps;
    view.start = Math.max(0, Math.min(view.start, duration - span));
    if (!isFinite(view.start)) view.start = 0;
  };

  function resize() {
    dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    const fitWas = !(view.pps > minPps() + 1e-6) || W === 0;
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (fitWas) view.pps = minPps();
    clampView(); draw();
  }

  function tickStep() {
    const target = 90 / view.pps; // ~90 px entre deux graduations
    const steps = [1 / fps, 2 / fps, 5 / fps, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];
    return steps.find(s => s >= target) || 600;
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const R = rows();
    const t0 = view.start, t1 = x2t(W);

    // graduation
    ctx.fillStyle = '#f5f5f7'; ctx.fillRect(0, 0, W, RULER);
    ctx.fillStyle = '#6e6e73'; ctx.font = '11px "Segoe UI Variable Text", "Segoe UI", sans-serif'; ctx.textBaseline = 'middle';
    const step = tickStep();
    for (let t = Math.floor(t0 / step) * step; t <= t1; t += step) {
      const x = Math.round(t2x(t)) + 0.5;
      ctx.fillRect(x, RULER - 7, 1, 7);
      ctx.fillText(fmtTime(t), x + 3, RULER / 2 - 2);
    }

    // vignettes
    if (sprite && sprite.complete && thumbs) {
      const [y0, y1] = R.thumbs, h = y1 - y0 - 4, w = h * thumbs.w / thumbs.h;
      const every = thumbs.every;
      // une vignette tous les « w » pixels, prise à l'instant le plus proche
      for (let x = Math.floor(t2x(0) % w) - w; x < W; x += w) {
        const t = x2t(x + w / 2);
        if (t < 0 || t > duration) continue;
        const i = Math.min(thumbs.count - 1, Math.max(0, Math.floor(t / every)));
        const sx = (i % thumbs.cols) * thumbs.w, sy = Math.floor(i / thumbs.cols) * thumbs.h;
        ctx.drawImage(sprite, sx, sy, thumbs.w, thumbs.h, x, y0 + 2, w, h);
      }
    } else {
      ctx.fillStyle = '#e8e8ed'; ctx.fillRect(0, R.thumbs[0] + 2, W, THUMB - 4);
    }

    // forme d'onde (un pic toutes les 10 ms)
    {
      const [y0, y1] = R.wave, mid = (y0 + y1) / 2, amp = (y1 - y0) / 2 - 3;
      ctx.fillStyle = '#e8e8ed'; ctx.fillRect(0, y0, W, y1 - y0);
      ctx.fillStyle = '#aeaeb2';
      for (let x = 0; x < W; x++) {
        const a = Math.floor(x2t(x) * 100), b = Math.max(a + 1, Math.floor(x2t(x + 1) * 100));
        let m = 0;
        for (let i = a; i < b && i < waveform.length; i++) if (i >= 0 && waveform[i] > m) m = waveform[i];
        if (m > 0) ctx.fillRect(x, mid - m * amp, 1, Math.max(1, m * amp * 2));
      }
    }

    // mots
    if (R.words) {
      const [y0, y1] = R.words;
      ctx.fillStyle = '#fafafc'; ctx.fillRect(0, y0, W, y1 - y0);
      ctx.font = '12px "Segoe UI", sans-serif'; ctx.textBaseline = 'middle';
      for (const w of words) {
        if (w.end < t0 || w.start > t1) continue;
        const x = t2x(w.start), xe = t2x(w.end);
        ctx.fillStyle = '#e3e3e8'; ctx.fillRect(x, y0 + 4, Math.max(1, xe - x - 1), y1 - y0 - 8);
        if (ctx.measureText(w.text).width <= xe - x + 4) {
          ctx.save(); ctx.beginPath(); ctx.rect(x, y0, xe - x - 2, y1 - y0); ctx.clip();
          ctx.fillStyle = '#424245'; ctx.fillText(w.text, x + 2, (y0 + y1) / 2);
          ctx.restore();
        }
      }
    }

    const bottom = R.words ? R.words[1] : R.wave[1];

    // notes
    for (const n of notes) {
      if (n.start == null) continue;
      const c = stateColor(n.state), x = t2x(n.start);
      const sel = selectedNote === n.id;
      if (n.end != null) {
        ctx.globalAlpha = sel ? 0.32 : 0.18; ctx.fillStyle = c;
        ctx.fillRect(x, RULER, t2x(n.end) - x, bottom - RULER);
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = c; ctx.fillRect(Math.round(x), RULER, sel ? 3 : 2, bottom - RULER);
      ctx.beginPath(); ctx.moveTo(x - 6, 0); ctx.lineTo(x + 6, 0); ctx.lineTo(x, 10); ctx.closePath(); ctx.fill();
    }

    // sélection en cours
    if (selection) {
      const x = t2x(selection.start);
      ctx.strokeStyle = '#0066cc'; ctx.lineWidth = 1.5;
      if (selection.end != null) {
        ctx.fillStyle = 'rgba(0,113,227,.16)'; ctx.fillRect(x, RULER, t2x(selection.end) - x, bottom - RULER);
        ctx.strokeRect(x, RULER, t2x(selection.end) - x, bottom - RULER);
      } else {
        ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(x, RULER); ctx.lineTo(x, bottom); ctx.stroke(); ctx.setLineDash([]);
      }
    }

    // tête de lecture
    const px = Math.round(t2x(time)) + 0.5;
    ctx.fillStyle = '#ff3b30'; ctx.fillRect(px - 0.5, 0, 2, bottom);
    ctx.fillRect(px - 5, 0, 11, 5);
  }

  // --- souris ---
  let drag = null;
  canvas.addEventListener('mousedown', e => {
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    if (y < 12) {
      const hit = notes.find(n => n.start != null && Math.abs(t2x(n.start) - x) < 7);
      if (hit) { emit('noteclick', hit); return; }
    }
    drag = { x0: x, t0: snap(x2t(x)) };
    time = drag.t0; emit('seek', time); draw();
  });
  window.addEventListener('mousemove', e => {
    if (!drag) return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left;
    if (Math.abs(x - drag.x0) < 4) return;
    const t = snap(x2t(Math.max(0, Math.min(W, x))));
    selection = { start: Math.min(drag.t0, t), end: Math.max(drag.t0, t) };
    time = t; emit('seek', t); draw();
  });
  window.addEventListener('mouseup', e => {
    if (!drag) return;
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left;
    if (Math.abs(x - drag.x0) < 4) selection = { start: drag.t0, end: null };
    else time = selection.start, emit('seek', time);
    drag = null; draw();
    if (selection.end != null && selection.end - selection.start < 1 / fps) selection.end = null;
    emit('select', { ...selection });
  });
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), x = e.clientX - r.left;
    if (e.ctrlKey) {
      const t = x2t(x);
      view.pps *= e.deltaY < 0 ? 1.25 : 0.8;
      clampView(); view.start = t - x / view.pps; clampView();
    } else {
      view.start += (e.deltaY + e.deltaX) / view.pps; clampView();
    }
    draw();
  }, { passive: false });
  new ResizeObserver(resize).observe(canvas);

  return {
    setMedia(m) {
      duration = Math.max(0.1, m.duration); fps = m.fps || 30; thumbs = m.thumbs; waveform = m.waveform || []; words = m.words || [];
      sprite = null;
      if (thumbs) { sprite = new Image(); sprite.onload = draw; sprite.src = thumbs.url; }
      view.pps = 0; resize();
    },
    setTime(t, follow = true) {
      time = t;
      if (follow && W) {
        const x = t2x(t);
        if (x > W - 30 || x < 0) { view.start = t - 30 / view.pps; clampView(); }
      }
      draw();
    },
    setNotes(list, sel) { notes = list; selectedNote = sel || null; draw(); },
    setSelection(s) { selection = s; draw(); },
    zoom(f) { const t = time; view.pps *= f; clampView(); view.start = t - (W / 2) / view.pps; clampView(); draw(); },
    fit() { view.pps = minPps(); view.start = 0; draw(); },
    get fps() { return fps; },
    get duration() { return duration; },
    on(ev, f) { handlers[ev].push(f); },
  };
}
