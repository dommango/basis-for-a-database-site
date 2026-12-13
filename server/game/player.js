// A public id for one device's Tonight's Five entries, so a board can add up a player's nights
// without showing anything that reads or changes them: a hash of the key's hash, cut short.
import { createHash } from 'node:crypto';

export const playerOf = (keyHash) => createHash('sha256').update(`sixer-player\n${keyHash}`).digest('hex').slice(0, 16);
