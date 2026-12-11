// The band's announced dates on the home screen: the next one still ahead, and the latest one already
// played that has no setlist in the archive yet. Both are read against the reader's own clock, so the
// page does not go stale between archive refreshes. The dates come from the band's official tour page
// by way of data.json; the line links to that page and loads nothing from it.
(function () {
  const TOUR = 'https://www.discobiscuits.com/shows';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const WAIT_DAYS = 14; // how long a played date may wait for its setlist before the line stops naming it

  const pad = (n) => String(n).padStart(2, '0');
  const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  function dayName(date, now) {
    const [y, m, d] = date.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}${y === now.getFullYear() ? '' : ' ' + y}`;
  }
  const where = (e) => [e.city, e.state].filter(Boolean).join(', ') || e.venue;

  // { next, waiting } for the archive's list of unplayed dates at a moment: next is the first date today
  // or later; waiting is the latest earlier date, played but not yet in the archive, if it is recent.
  function read(list, now = new Date()) {
    const today = isoDay(now);
    const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - WAIT_DAYS);
    const past = list.filter((e) => e.date < today && e.date >= isoDay(since));
    return { next: list.find((e) => e.date >= today) || null, waiting: past.length ? past[past.length - 1] : null, today };
  }

  // The words of the line, or null when there is nothing announced to name.
  function line(list, now = new Date()) {
    const { next, waiting, today } = read(list, now);
    const parts = [];
    if (waiting) parts.push(`${dayName(waiting.date, now)}, ${waiting.city || waiting.venue}: setlist to come`);
    if (next) parts.push(next.date === today ? `Tonight: ${where(next)}` : `Next show: ${dayName(next.date, now)}, ${where(next)}`);
    return parts.length ? parts.join(' · ') : null;
  }

  function node(list, now = new Date()) {
    const words = line(list, now);
    if (!words) return null;
    const { el } = HUB;
    return el('p', { class: 'home-next mono', id: 'home-next' }, [
      el('span', { text: words + ' · ' }),
      el('a', { class: 'link', href: TOUR, target: '_blank', rel: 'noopener', text: 'Tour dates' }),
    ]);
  }

  HUB.upcoming = Object.freeze({ read, line, node, TOUR });
})();
