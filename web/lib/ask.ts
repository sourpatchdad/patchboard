// Ask one question from anywhere, and wait for the answer. The words show in
// Patchboard's own dialog (components/Dialog.tsx), which the shell always holds.

export interface Question {
  title: string;
  about: string;
  /** The answer that changes nothing. Escape gives it too. */
  no: string;
  /** Left out when there is nothing to choose: something failed, and this says so. */
  yes?: string;
}

let asked: { q: Question; answer: (yes: boolean) => void } | null = null;
const watching = new Set<() => void>();
const tell = () => watching.forEach((f) => f());

/** Whether they said yes. A second question answers the first with no, and so does `over`, once there is nothing left to ask. */
export function ask(q: Question, over?: AbortSignal): Promise<boolean> {
  asked?.answer(false);
  return new Promise((done) => {
    const mine = {
      q,
      answer: (yes: boolean) => {
        if (asked === mine) {
          asked = null;
          tell();
        }
        done(yes);
      },
    };
    asked = mine;
    over?.addEventListener('abort', () => mine.answer(false), { once: true });
    tell();
  });
}

export const asking = () => asked;
export function onAsk(f: () => void): () => void {
  watching.add(f);
  return () => void watching.delete(f);
}
