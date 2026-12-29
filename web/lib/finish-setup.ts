// The end of the first-run sheet, for both ways out: Open Patchboard and a
// restore. The password typed on the sheet is set, the server is asked
// whether sign-in is on, then the sheet is marked done. A retry after a
// failure skips what already worked: once the password is set, setting it
// again would need the current one. Without a password, where the sheet asks
// for one, finishing sends the choice to stay open; the server refuses
// without it (server/firstrun.ts).

/** Sends a change; the reason it failed, or null. */
export type Post = (url: string, method: string, body: unknown) => Promise<string | null>;

export type Failed = { field: 'password' | 'open' | 'done'; text: string } | null;

/** One per sheet: it remembers a password it has already set. */
export function setupFinisher(post: Post, signInMode: () => Promise<string | null>, t: (text: string) => string) {
  let set: string | null = null;
  return async (password: string, askPassword: boolean, open = false): Promise<Failed> => {
    if (askPassword && !password && !open) return { field: 'open', text: t('Set a password, or tick Use it without a password.') };
    if (password && askPassword) {
      if (set !== password) {
        // Changed after it was set: the server wants the one in effect.
        const e = await post('/api/auth/settings', 'PUT', { mode: 'password', password, ...(set ? { current: set } : {}) });
        if (e) return { field: 'password', text: e };
        set = password;
      }
      if ((await signInMode()) !== 'password') return { field: 'password', text: t("The password didn't save. Try again.") };
    }
    const e = await post('/api/first-run/done', 'POST', askPassword && !password ? { open: true } : {});
    return e ? { field: 'done', text: e } : null;
  };
}
