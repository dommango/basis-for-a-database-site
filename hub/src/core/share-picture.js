// Hand a picture drawn in the page to the reader: the phone's share sheet with the picture attached;
// where a browser can't share files, the clipboard; where it can't copy one, a download. Nothing leaves
// the page but the picture, and only where the reader sends it. The one address a picture carries is
// SITE, the live site, so a picture made from any copy of the page still points people there.
(function () {
  const { el } = HUB;
  const SITE = 'basis-for-a-database.up.railway.app';

  const blobOf = (canvas) => new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error('no picture'))), 'image/png'));

  // The picture as a download named `file`. The object URL stays in this page.
  function save(blob, file) {
    const href = URL.createObjectURL(blob), a = el('a', { href, download: file, hidden: true });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return 'saved';
  }

  // 'shared', 'closed', 'copied' or 'saved', for what happened. A reader closing the share sheet is not a failure.
  async function share(blob, { file, title, text }) {
    const f = new File([blob], file, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try {
        await navigator.share({ files: [f], title, text });
      } catch (e) {
        return e.name === 'AbortError' ? 'closed' : save(blob, file);
      }
      return 'shared';
    }
    if (navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === 'function') {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return 'copied';
      } catch (e) {
        return save(blob, file);
      }
    }
    return save(blob, file);
  }

  HUB.sharePicture = Object.freeze({ SITE, blobOf, save, share });
})();
