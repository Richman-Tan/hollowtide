// The logbook as it is kept: which sights have been found, when, in what light and how deep, each with a
// picture; and which of the three lights have been dived in. In localStorage, under a key of its own.

export interface Entry {
  /** when it was found: milliseconds since 1970 */
  at: number;
  /** the light it was found in: 'noon', 'dusk' or 'moon' */
  light: string;
  /** metres under the surface */
  depth: number;
  /** a small picture of the moment: the address of a JPEG that holds it (data:) */
  picture?: string;
}

export interface Book {
  found: Record<string, Entry>;
  /** the lights dived in so far */
  lights: string[];
}

const KEY = 'hollowtide-log';

export function loadBook(): Book {
  const book: Book = { found: {}, lights: [] };
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Book>;
    for (const [id, entry] of Object.entries(stored.found ?? {})) {
      if (entry && typeof entry.at === 'number') book.found[id] = entry;
    }
    if (Array.isArray(stored.lights)) book.lights = stored.lights.filter((light) => typeof light === 'string');
  } catch {
    // unreadable, or storage is blocked: an empty book, kept for this visit
  }
  return book;
}

/** Remembers the book. Where there is no room for the pictures it is kept without them. */
export function saveBook(book: Book): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(book));
  } catch {
    try {
      const bare: Book = { found: {}, lights: book.lights };
      for (const [id, entry] of Object.entries(book.found)) bare.found[id] = { ...entry, picture: undefined };
      localStorage.setItem(KEY, JSON.stringify(bare));
    } catch {
      // storage is blocked: the book lasts as long as the page does
    }
  }
}
