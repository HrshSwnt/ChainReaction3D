/** Letters and digits that are hard to confuse when read aloud or copied by hand. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;

export function createRoomCode(random: () => number = Math.random): string {
  return Array.from(
    { length: ROOM_CODE_LENGTH },
    () => ALPHABET[Math.floor(random() * ALPHABET.length)],
  ).join('');
}

/** Reads a code typed by hand or pasted as a whole link. Returns null if it cannot be one. */
export function parseRoomCode(text: string): string | null {
  const code = (text.match(/#room=(\w+)/)?.[1] ?? text).replace(/[\s-]/g, '').toUpperCase();
  const isValid = code.length === ROOM_CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c));
  return isValid ? code : null;
}

/** The code is in the fragment, which browsers do not send to the web server. */
export function createRoomLink(pageUrl: string, code: string): string {
  return `${pageUrl.split('#')[0]}#room=${code}`;
}
