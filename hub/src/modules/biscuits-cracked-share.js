// Bisco Cracked's last card, the Photograph: the share picture itself as the drawing, a choice of its
// four shapes, and Save and Share. Sharing is silent and stays in the page: the picture is drawn here and
// handed to the phone's own share sheet (or, where a browser has none for files, copied or saved), so no
// host is asked for anything, no audio or video goes with it, and the one link it carries is the general
// address of the story, never the reader's nights.
(function () {
  const { el } = HUB;
  const { cv } = HUB.crackedDraw;
  const { h, t, fine } = HUB.crackedParts;
  const { SHAPES, ORDER, LINK, drawPhotograph, picture } = HUB.crackedPhoto;
  const SAID = Object.freeze({ copied: 'Picture copied.', saved: 'Picture saved.', shared: '', closed: '', failed: 'The picture could not be made in this browser.' });

  const fileName = (shape) => `bisco-cracked-${shape}.png`;
  const { blobOf } = HUB.sharePicture;
  const save = (blob, shape) => HUB.sharePicture.save(blob, fileName(shape));
  const share = (blob, shape) => HUB.sharePicture.share(blob, { file: fileName(shape), title: 'Bisco Cracked', text: `Crack yours: ${location.origin}${LINK}` });

  // The Photograph. k: { D, P, T }; F: the facts. The pictures are drawn ahead, once the fonts are in,
  // so pressing Share opens the sheet while the press still counts as the reader's.
  function card(k, c, F) {
    let shape = 'story', last = null;
    const made = new Map();
    const ready = (s) => {
      if (!made.has(s)) made.set(s, (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => blobOf(picture(k, F, s))));
      return made.get(s);
    };
    const box = h('div', 'ck-photo-box');
    const said = el('p', { class: 'ck-said', 'aria-live': 'polite' });

    function paint() {
      if (!last) return;
      const [w, hh, px] = last, L = SHAPES[shape];
      const pw = Math.min(w, (hh * L.W) / L.H), ph = (pw * L.H) / L.W;
      const pic = cv(pw, ph, px, (g) => { g.scale(pw / L.W, pw / L.W); drawPhotograph(g, k, F, shape); }, 'ck-photo');
      pic.style.left = `calc(var(--u) * ${(w - pw) / 2})`;
      pic.style.top = `calc(var(--u) * ${(hh - ph) / 2})`;
      box.replaceChildren(pic);
    }

    const chips = ORDER.map((s) => el('button', { type: 'button', class: 'ck-chip', 'data-shape': s, 'aria-pressed': String(s === shape), text: SHAPES[s].label }));
    for (const b of chips) {
      b.addEventListener('click', () => {
        shape = b.dataset.shape;
        for (const x of chips) x.setAttribute('aria-pressed', String(x === b));
        said.textContent = '';
        paint();
        ready(shape);
      });
    }

    const act = (fn) => async () => {
      said.textContent = '';
      const s = shape;
      let blob;
      try { blob = await ready(s); } catch (e) { said.textContent = SAID.failed; return; }
      const outcome = await fn(blob, s);
      if (outcome === 'copied' || outcome === 'saved' || outcome === 'shared') HUB.visits.event('cracked/shared');
      said.textContent = SAID[outcome];
    };
    const saveBtn = el('button', { type: 'button', class: 'ck-btn ck-save', text: 'Save the picture', onclick: act(save) });
    const shareBtn = el('button', { type: 'button', class: 'ck-btn ck-share', text: 'Share', onclick: act(share) });

    return {
      figure: null,
      art(w, hh, px) {
        last = [w, hh, px];
        paint();
        // After the flash has run its course, so drawing the full-size picture never holds it up.
        setTimeout(() => ready(shape), HUB.motion.T.beat + HUB.motion.T.tick);
        return [box];
      },
      lines: [h('div', 'ck-chips', chips), h('div', 'ck-btns', [saveBtn, shareBtn]), said,
        fine('Your marked shows stay in this browser and never go in the address bar.')],
    };
  }

  HUB.crackedFacesShare = Object.freeze({ card, share, save });
})();
