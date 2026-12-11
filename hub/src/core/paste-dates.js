// Show dates out of whatever a fan pastes: 1999-12-31, 12/31/99, Dec 31, 1999, 31 Dec 1999, with
// any other text around them. Each date found is read as the show key it names (a second show on a
// date keeps the hub's -2 suffix); a date with no show, or no such day, is reported back as typed.
(function () {
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
  const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';
  const YEAR = "('?\\d{2}|\\d{4})";
  // Order matters: each alternative claims its text before a later one can read part of it.
  const SHAPES = [
    { re: '(\\d{4})-(\\d{1,2})-(\\d{1,2})(-2)?', groups: 4, read: ([y, mo, d, two]) => [y, mo, d, two] },
    { re: '(\\d{1,2})[/.-](\\d{1,2})[/.-](\\d{4}|\\d{2})', groups: 3, read: ([mo, d, y]) => [y, mo, d] },
    { re: `${MON}\\s+${DAY},?\\s+${YEAR}`, groups: 3, read: ([mo, d, y]) => [y, monthOf(mo), d] },
    { re: `${DAY}\\s+${MON},?\\s+${YEAR}`, groups: 3, read: ([d, mo, y]) => [y, monthOf(mo), d] },
  ];
  const ALL = new RegExp(SHAPES.map((s) => `(?<![\\w/.-])(${s.re})(?![\\w/-]|\\.\\d)`).join('|'), 'gi');

  function monthOf(name) { return MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1; }

  // A two-digit year is the band's: 90–99 are the 1900s, the rest the 2000s.
  function fullYear(y) {
    const t = String(y).replace("'", '');
    if (t.length === 4) return +t;
    return +t >= 90 ? 1900 + +t : 2000 + +t;
  }

  // [year, month, day, suffix] to a key, or null when the date itself is impossible.
  function keyOf([y, mo, d, suffix]) {
    const year = fullYear(y), month = +mo, day = +d;
    if (month < 1 || month > 12 || day < 1) return null;
    if (day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return null;
    const pad = (n) => String(n).padStart(2, '0');
    return `${year}-${pad(month)}-${pad(day)}${suffix || ''}`;
  }

  // The matched shape's own groups, out of the combined pattern's match.
  function partsOf(m) {
    let at = 1;
    for (let s = 0; s < SHAPES.length; s++) {
      if (m[at] !== undefined) return SHAPES[s].read(m.slice(at + 1, at + 1 + SHAPES[s].groups));
      at += 1 + SHAPES[s].groups;
    }
    return null;
  }

  // isShow(key) says whether the archive holds that key. Returns the keys in the order pasted,
  // each once, and the dates that are not shows (or not real days), as the fan typed them.
  HUB.pasteDates = function pasteDates(text, isShow) {
    const keys = [], unknown = [], seen = new Set();
    for (const m of String(text).matchAll(ALL)) {
      const key = keyOf(partsOf(m));
      if (!key || !isShow(key)) { unknown.push(m[0]); continue; }
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push(key);
    }
    return { keys, unknown };
  };
})();
