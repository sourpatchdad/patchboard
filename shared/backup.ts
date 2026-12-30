// What the full backup's screens and routes tell each other. Names, counts
// and times: never a value, a key or a path.

/** Fewer letters than this are guessed too soon by whoever finds the file. */
export const PASSPHRASE_MIN = 10;
export const PASSPHRASE_MAX = 200;

export interface BackupInfo {
  /** Why no backup can be made here, if none can. */
  refused?: 'demo' | 'readonly' | 'signin';
  /** Making or restoring one asks for the current password. */
  password: boolean;
  /** Integrations set in the environment, which no backup holds. */
  outside: string[];
  /** Saved values no key opens, which a backup can only carry as they are. */
  unreadable: number;
  /** What the last restore replaced, still kept. */
  previous?: { id: string; at: number; bytes: number; /** Sign-in was off there, and is on here. */ signInOff?: true };
  /** How the last restore went. */
  last?: { ok: boolean; kind: 'backup' | 'before'; at: number; made?: string; why?: 'damaged' | 'move' | 'start' };
}

/** A backup file, sent and not opened yet. */
export interface BackupUpload {
  id: string;
  app: string;
  made: string;
}

export interface BackupPreview extends BackupUpload {
  /** The server's name in it, empty when it has none. */
  name: string;
  boards: number;
  apps: number;
  connections: number;
  secrets: number;
  icons: number;
  /** The person's own, for the Pictures widget. */
  pictures: number;
  /** The first day of its history. */
  since?: number;
  /** Household devices and API keys in it that this server doesn't have: they work again afterward. */
  devices: string[];
  keys: string[];
  /** Integrations that were set in the environment there, and aren't here. */
  outside: string[];
  /** Files in it that aren't pictures, whatever they are called. They stay behind. */
  leftOut: number;
  /** Values in it that no key opens. */
  unreadable: number;
  /** How people sign in afterward: with the backup's password, this server's, what the environment says, or not at all. */
  signIn: 'backup' | 'kept' | 'environment' | 'off';
}
