// The public id beside a name on a board, which shows nothing that reads or changes an entry: a hash of the
// key's hash, cut short. A device's Tonight's Five entries all carry one id, so the run's board can add up a
// player's nights. Call the Jam's weekly and all-time boards are added up here on the server and send no id, so there the
// day is hashed in too: an id marks a device's row on one day's board and says nothing about any other day's.
import { createHash } from 'node:crypto';

const idOf = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);

export const playerOf = (keyHash) => idOf(`sixer-player\n${keyHash}`);
export const jamPlayerOf = (day, keyHash) => idOf(`jam-player\n${day}\n${keyHash}`);
