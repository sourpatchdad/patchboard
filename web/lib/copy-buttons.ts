// A Copy button on every code block in Markdown somebody wrote: these are
// commands and settings meant to be pasted.

import { copyText } from './copy.ts';
import { t } from './i18n.ts';

export function addCopyButtons(root: HTMLElement | null): void {
  for (const pre of root?.querySelectorAll('pre') ?? []) {
    if (pre.parentElement?.classList.contains('code-block')) continue;
    const block = document.createElement('div');
    block.className = (pre.textContent ?? '').trim().includes('\n') ? 'code-block' : 'code-block is-line';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy';
    button.textContent = t('Copy');
    button.addEventListener('click', async () => {
      button.textContent = (await copyText((pre.textContent ?? '').replace(/\n$/, ''))) ? t('Copied') : t('Select and copy');
      setTimeout(() => (button.textContent = t('Copy')), 1600);
    });
    pre.replaceWith(block);
    block.append(pre, button);
  }
}
