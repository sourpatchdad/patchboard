// Cleans HTML somebody else wrote before the page shows it: articles, release
// notes and runbooks. A link in one opens in a new tab, so Patchboard stays
// where it was, and sends no referrer. A link to a place in the same text stays.
// Only pages loaded when opened import this, so it isn't in the first page load.

import DOMPurify from 'dompurify';

export const purify = DOMPurify();

purify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName !== 'A' || node.getAttribute('href')?.startsWith('#')) return;
  node.setAttribute('target', '_blank');
  node.setAttribute('rel', 'noopener noreferrer');
});
