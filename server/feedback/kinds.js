// The vocabulary a note is filed and triaged under, shared by the submit route, both
// stores and the triage page. The migration's CHECK constraints hold the same lists.
export const FEEDBACK_TYPES = Object.freeze({
  idea: 'An idea',
  broken: 'Something broken',
  data: 'A data fix',
  hi: 'Just saying hi',
});

export const FEEDBACK_STATUSES = Object.freeze(['new', 'seen', 'done', 'spam']);

// The most rows one triage page lists.
export const LIST_LIMIT = 200;
