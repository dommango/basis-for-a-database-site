// Sharing Follow the Tour: a link that opens the map on the year on screen.
//
// The year travels in the address (#follow-the-tour-2001, see core/router.js), so a shared link
// is only the page's own address: nothing is uploaded and no other host is asked for anything.
// A phone opens its share sheet; a desk gets the link on the clipboard, which is what people
// there want. If the browser refuses both, the link is shown so it can be copied by hand.
(function () {
  const { el } = HUB;
  const ID = 'follow-the-tour';
  const SAID_MS = 4000;      // how long "Link copied" stays up

  HUB.tourShare = function tourShare() {
    const button = el('button', { type: 'button', class: 'icon-btn ftt-share', 'aria-label': 'Share a link' }, HUB.icon('share'));
    const said = el('span', { class: 'ftt-shared', role: 'status' });
    let timer = 0;

    // `keep` leaves the text up: a link shown to be copied by hand must not vanish under the reader.
    function say(text, keep) {
      clearTimeout(timer);
      said.textContent = text;
      if (!keep) timer = setTimeout(() => { said.textContent = ''; }, SAID_MS);
    }

    // The address of this page on `year`, or on the whole tour when no year is on screen yet.
    function link(year) {
      const url = new URL(location.href);
      url.hash = year == null ? ID : `${ID}-${year}`;
      return url.href;
    }

    async function send(year, text) {
      const url = link(year);
      if (navigator.share && !HUB.env.finePointer) {
        try { await navigator.share({ title: document.title, text, url }); return; } catch (err) {
          // Closing the share sheet is an answer, not a failure.
          if (err.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(url);
        say(year == null ? 'Link copied.' : `Link to ${year} copied.`);
      } catch (err) {
        say(url, true);
      }
    }

    return Object.freeze({ button, said, link, send, destroy() { clearTimeout(timer); } });
  };
})();
