/** The app's asterisk: six arms with round ends, each with a slight curve, to go with the italic ampersand of its name. */
export const asterisk = (size = 14): string => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${ASTERISK_ARMS}</svg>`;
/** Only its outline, for something that can be marked with it: the arms' edges, with the inside painted over them. */
export const asteriskOutline = (size = 14): string => `<svg viewBox="-1 -1 18 18" width="${size}" height="${size}" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">${ASTERISK_ARMS}</g><g fill="#fff">${ASTERISK_ARMS}</g></svg>`;
const ARM = "M7.1 8C7.4 6.1 6.6 4.5 6.55 2.8C6.5 1.6 7.3 1 8.3 1C9.4 1.1 9.8 1.9 9.4 3C8.9 4.5 8.6 6.1 8.9 8Z";
const ASTERISK_ARMS = [0, 60, 120, 180, 240, 300].map((a) => `<path d="${ARM}" transform="rotate(${a} 8 8)"/>`).join("");
