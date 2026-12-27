/** The app's asterisk, six straight, heavy arms. */
export const asterisk = (size = 14): string => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${ASTERISK_ARMS}</svg>`;
/** Only its outline, for something that can be marked with it: the arms' edges, with the inside painted over them. */
export const asteriskOutline = (size = 14): string => `<svg viewBox="-1 -1 18 18" width="${size}" height="${size}" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">${ASTERISK_ARMS}</g><g fill="#fff">${ASTERISK_ARMS}</g></svg>`;
/** Wherever it stands for settings or customisations it is red, also in a menu or on a button that has another colour. */
export const settingsAsterisk = (size = 14): string => asterisk(size).replace('fill="currentColor"', `fill="${ASTERISK_RED}"`);
export const ASTERISK_RED = "#a4482f";
/** Three bars across the middle, their corners slightly rounded. */
const BAR = "M7 0.8H9A0.65 0.65 0 0 1 9.65 1.45V14.55A0.65 0.65 0 0 1 9 15.2H7A0.65 0.65 0 0 1 6.35 14.55V1.45A0.65 0.65 0 0 1 7 0.8Z";
const ASTERISK_ARMS = [0, 60, 120].map((a) => `<path d="${BAR}" transform="rotate(${a} 8 8)"/>`).join("");
