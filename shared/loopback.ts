// Addresses that mean "this same machine". Typed in a browser, one is the
// computer in front of you. Asked by Patchboard from its own container, the
// same address is that container, so it never reaches another app.

const HERE = /^(?:[a-z][a-z0-9+.-]*:\/\/)?(?:[^/@?#]*@)?(localhost|[^/:@?#]+\.localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?=[:/?#]|$)/i;

/** The host in an address that means this same machine, or null. */
export const loopbackHost = (address: string | undefined): string | null => HERE.exec((address ?? '').trim())?.[1].toLowerCase() ?? null;
