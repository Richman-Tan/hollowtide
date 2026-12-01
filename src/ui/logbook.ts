// The logbook on the page: the card that comes down from the top when a sight is found, and the book itself,
// which is a page of the pause panel: a card for each sight, the found ones with the picture taken at the
// moment, the light and the depth, the others with a hint and no name.
import type { Book } from '../log/book';
import { SIGHTS, type Sight } from '../log/sights';

/** How a card says which light a sight was found in. */
const LIGHTS: Record<string, string> = { noon: 'At noon', dusk: 'At dusk', moon: 'By moonlight' };
/** Seconds a card stays, and from one going to the next coming. */
const STAYS = 6.5;
const BETWEEN = 0.9;

export interface Logbook {
  /** the book is the page that is up */
  readonly shown: boolean;
  /** A sight has been found: its card comes down, when any before it have gone. `also` is one more line. */
  announce(sight: Sight, picture: string, also?: string): void;
  /** Says something else the way a find is said (the book is full). */
  say(title: string, line: string): void;
  show(): void;
  hide(): void;
  /** Writes how many have been found on the panel's button. */
  count(): void;
}

const at = (id: string) => document.getElementById(id)!;
const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
};

/** @param empty called when a new book has been asked for, twice over */
export function createLogbook(book: Book, empty: () => void): Logbook {
  const body = document.body.classList;
  const card = at('found');
  const found = () => SIGHTS.filter((sight) => book.found[sight.id]).length;

  // ---- the card: one at a time, each for a few seconds
  const waiting: (() => void)[] = [];
  let busy = false;
  const next = () => {
    const write = waiting.shift();
    busy = !!write;
    if (!write) return;
    write();
    card.className = 'on';
    setTimeout(() => (card.className = ''), STAYS * 1000);
    setTimeout(next, (STAYS + BETWEEN) * 1000);
  };
  const put = (picture: string, small: string, title: string, line: string) => {
    waiting.push(() => {
      const image = at('found-picture') as HTMLImageElement;
      image.hidden = !picture;
      image.src = picture;
      at('found-count').textContent = small;
      at('found-name').textContent = title;
      at('found-line').textContent = line;
    });
    if (!busy) next();
  };

  // ---- the book
  const page = (sight: Sight) => {
    const entry = book.found[sight.id];
    const figure = make('figure', '', entry ? '' : 'sought');
    if (entry?.picture) {
      const image = make('img');
      image.src = entry.picture;
      image.alt = `Your picture of ${sight.name.toLowerCase()}`;
      figure.append(image);
    } else figure.append(make('i', entry ? '' : '?'));
    const caption = make('figcaption');
    if (entry) {
      caption.append(
        make('b', sight.name),
        make('span', sight.line),
        make('small', `${LIGHTS[entry.light] ?? ''} · ${Math.round(entry.depth)} m down`),
      );
    } else caption.append(make('span', sight.hint));
    figure.append(caption);
    return figure;
  };
  const count = () => {
    const n = found();
    at('open-log').textContent = `Logbook ${n}/${SIGHTS.length}`;
    at('log-count').textContent =
      n === SIGHTS.length ? `All ${n} found` : `${n} of ${SIGHTS.length} found · the rest are waiting`;
  };
  const again = at('log-new');
  const NEW = again.textContent;
  let sure = 0;
  again.onclick = () => {
    // (asked twice: the pictures cannot be had back)
    if (again.textContent !== NEW) {
      again.textContent = NEW;
      empty();
      return;
    }
    again.textContent = 'Press again to empty it';
    clearTimeout(sure);
    sure = window.setTimeout(() => (again.textContent = NEW), 4000);
  };

  return {
    get shown() {
      return body.contains('log');
    },
    announce(sight, picture, also = '') {
      put(picture, `Logged · ${found()} of ${SIGHTS.length}${also && ' · ' + also}`, sight.name, sight.line);
    },
    say: (title, line) => put('', 'Logbook', title, line),
    show() {
      count();
      at('sights').replaceChildren(...SIGHTS.map(page));
      body.add('log');
      at('menu').scrollTop = 0;
      // (now, and again in a moment: the panel cannot take the focus while it is still fading in)
      at('log-back').focus();
      setTimeout(() => body.contains('log') && at('log-back').focus({ preventScroll: true }), 150);
    },
    hide: () => body.remove('log'),
    count,
  };
}
