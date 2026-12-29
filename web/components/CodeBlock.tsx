import { useState } from 'react';
import { copyText } from '../lib/copy.ts';
import { t } from '../lib/i18n.ts';

/** A command or settings on their own line, with Copy. Inside a sentence it's a plain <code>. */
export function CodeBlock({ text }: { text: string }) {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <div className={text.trim().includes('\n') ? 'code-block' : 'code-block is-line'}>
      <pre>
        <code>{text}</code>
      </pre>
      <button
        type="button"
        className="copy"
        onClick={async () => {
          setSaid((await copyText(text)) ? t('Copied') : t('Select and copy'));
          setTimeout(() => setSaid(null), 1600);
        }}
      >
        {said ?? t('Copy')}
      </button>
    </div>
  );
}
