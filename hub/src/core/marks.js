// The source's own marks on a performance, one bit each in a track's `marks`, in the order
// export.py's FLAGS packs them, with the words a setlist prints them in.
(function () {
  const MARKS = Object.freeze({ inverted: 1, dyslexic: 2, unfinished: 4, beginningOnly: 8, middleOnly: 16, endingOnly: 32 });
  const WORDS = Object.freeze([[MARKS.inverted, 'inverted'], [MARKS.dyslexic, 'dyslexic'], [MARKS.unfinished, 'unfinished'],
    [MARKS.beginningOnly, 'beginning only'], [MARKS.middleOnly, 'middle only'], [MARKS.endingOnly, 'ending only']]);

  HUB.MARKS = MARKS;
  // A track's marks as words, in a fixed order: [] for a track the source marks no way.
  HUB.markWords = (bits) => WORDS.filter(([bit]) => bits & bit).map(([, word]) => word);
})();
