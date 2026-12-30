/** Whole hours and minutes. Rounded before it is split, so 1 h 59.6 min is 2 h 0 and never 1 h 60. */
export function hoursMinutes(minutes: number): { h: number; m: number } {
  const all = Math.max(0, Math.round(minutes));
  return { h: Math.floor(all / 60), m: all % 60 };
}
