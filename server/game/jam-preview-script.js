// The script of /admin/game/jams/upcoming: the page's own part (jam-preview-client.js, and jam-picker-client.js
// over jam-take-client.js for picking a start) after the very files Call the Jam
// plays its clips through, so what the admin hears is cut, levelled and started as a player will hear it. They are read
// as this module loads, as jam.js reads the rules; the Dockerfile copies them into the image.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, '..', '..', 'hub', 'src');
const SOUND_FILES = Object.freeze(['core/util.js', 'core/player.js', 'modules/biscuits-cracked-mixer.js', 'modules/biscuits-cracked-slice.js',
  'modules/name-that-jam-game.js', 'modules/name-that-jam-level.js', 'modules/name-that-jam-server.js', 'modules/name-that-jam-fetch.js',
  'modules/name-that-jam-sound.js']);

export const PREVIEW_SCRIPT = [...SOUND_FILES.map((file) => join(SRC, file)),
  ...['jam-take-client.js', 'jam-picker-client.js', 'jam-preview-client.js'].map((file) => join(HERE, file))]
  .map((path) => readFileSync(path, 'utf8')).join('\n;\n');
