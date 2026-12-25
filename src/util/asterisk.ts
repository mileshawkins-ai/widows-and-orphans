/** The app's asterisk: five curled petals with round ends, drawn to go with the italic ampersand of its name. */
export const asterisk = (size = 14): string => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${ASTERISK_PETALS}</svg>`;
const PETAL = "M8 8C7.2 6.3 7.7 5.2 7.2 4C6.9 3.2 7 1.7 8.3 1.5C9.7 1.3 10.3 2.7 9.7 3.8C9 5.1 8.2 5.9 8 8Z";
const ASTERISK_PETALS = [0, 72, 144, 216, 288].map((a) => `<path d="${PETAL}" transform="rotate(${a} 8 8)"/>`).join("");
