// The Pictures widget: what the server and the browser say to each other
// about the person's own pictures and Immich's.

/** A picture Patchboard keeps: named after what is in it, so the same one is kept once. */
export const PICTURE_NAME = /^[a-f0-9]{32}\.(?:jpg|png|webp)$/;
/** The longest side the browser sends. Sharp on the largest screen a board is shown on. */
export const PICTURE_SIDE = 2560;
export const PICTURE_MAX = 5 * 1024 * 1024;
export const PICTURES_COUNT = 200;
export const PICTURES_TOTAL = 300 * 1024 * 1024;

export interface OwnPicture {
  file: string;
  size: number;
  at: number;
  /** Names of the boards whose Pictures widgets show it. */
  boards: string[];
}

export interface OwnPictures {
  pictures: OwnPicture[];
  /** Bytes in all. */
  used: number;
  /** The demo has pictures of its own and takes none. */
  demo?: true;
}

/** What one widget shows now, in order. */
export interface WidgetPictures {
  pictures: { src: string; /** On this day: the year it was taken. */ year?: number }[];
  /** It asks for something that isn't there: no connection, no album picked. */
  needs?: 'immich' | 'album';
}

/** How long each stays up, from the setting: null for "only when pressed". */
export const turnMs = (every: string | undefined): number | null => (every === 'press' ? null : (Number(every) || 5) * 60_000);

/** Which one is up: the same on every screen at the same time, and `pressed` further where someone pressed for the next. */
export const pictureAt = (now: number, every: string | undefined, pressed: number, total: number): number => {
  const turn = turnMs(every);
  return total ? ((turn ? Math.floor(now / turn) : 0) + pressed) % total : 0;
};
