// Photo mode: the moment stands still, nothing but the world is on screen, and a picture of it can be saved,
// larger than the screen. The moment can be run back and on to choose it; and a photograph can be given an
// exposure, a grid to set it out by, and a depth of field, each for that photograph only.
import type { Renderer } from '../render/renderer';
import type { Note } from '../ui/note';
import { cap, coarse, photoHint } from './lines';

/** How fast the moment runs while its key is held, as a share of the world's own pace. */
const SCRUB_SPEED = 0.6;
/** How far the exposure can be moved from what the eye has, in stops, and by how much a press moves it. */
const STOPS = 2;
const STOP = 0.5;
/** The most pixels a saved picture has: a 4K frame. */
const PHOTO_PIXELS = 3840 * 2160;

export interface Photo {
  readonly on: boolean;
  /** how much brighter than the eye has it the photograph is being taken, in stops (darker: negative) */
  readonly stops: number;
  set(on: boolean): void;
  /** A key that is not a movement key, by the action it stands for. Says whether photo mode took it. */
  key(code: string): boolean;
  /** The scene time a frame is drawn at, given the last one's and the seconds since: it stands, or is run. */
  moment(time: number, dt: number): number;
  /** Before a frame is drawn at `time`: saves the picture, if one has been asked for. */
  frame(time: number): void;
}

export interface PhotoNeeds {
  renderer: Renderer;
  canvas: HTMLCanvasElement;
  note: Note;
  /** what a key stands for, by its KeyboardEvent.code (keys can be chosen) */
  bound(code: string): string;
  /** the canvas's full size in device pixels, as far as the renderer goes */
  fullPixels(): number;
  /** photo mode has begun or ended, or its exposure has been moved: the rest of the page follows */
  changed(): void;
  /** a picture has been saved, and the picture's size put back: what was being measured starts again */
  resized(): void;
  /**
   * A picture has just been drawn to be saved, and the canvas still holds it. What is returned is said after
   * the line that says it was saved (the logbook says what it has kept of it).
   */
  taken(): string;
}

export function createPhoto({ renderer, canvas, note, bound, fullPixels, changed, resized, taken }: PhotoNeeds): Photo {
  let on = false;
  let stops = 0;
  /** a picture has been asked for: it is taken before the next frame */
  let shoot = false;
  /** which way the moment is being run: -1 back, 1 on, 0 still */
  let scrub = 0;
  /** the grid of thirds is wanted (it is kept from one photograph to the next) */
  let thirds = false;
  const body = document.body.classList;
  const set = (next: boolean) => {
    on = next;
    scrub = 0;
    body.toggle('photo', on);
    body.toggle('thirds', on && thirds);
    if (on) note.hold(photoHint());
    else {
      note.clear();
      // what was set for the photograph goes with it: the exposure, and the focus
      stops = 0;
      setFocus(false);
    }
    changed();
  };
  /** A brighter photograph, or a darker one: half a stop at a time, two stops either way. */
  const expose = (by: number) => {
    stops = Math.max(-STOPS, Math.min(STOPS, stops + by));
    changed();
    const size = Math.abs(stops);
    note(
      stops ? `Exposure ${stops > 0 ? '+' : '−'}${size} stop${size === 1 ? '' : 's'}` : 'Exposure as the eye has it',
    );
  };
  /** The grid of thirds over the picture, to set it out by. It is the page's: a saved picture has none. */
  const setThirds = (next: boolean) => {
    thirds = next;
    body.toggle('thirds', next);
    note(next ? 'Grid on: it is not in the picture' : 'Grid off');
  };
  /**
   * A lens held at one distance: that of whatever is in the middle of the picture when it is switched on.
   * What is nearer or further goes soft, the more the further from it (render/passes/focus.ts).
   */
  const setFocus = (next: boolean, say = false) => {
    renderer.softFocus = renderer.refocus = next;
    if (!say) return;
    note(
      next
        ? `Focus held on the middle of the picture: nearer and further go soft. ${coarse() ? '◎' : cap('KeyO')} lets go`
        : 'Focus let go: all of it is sharp',
    );
  };
  /** Asks for the picture, and says so at once: writing a large one out takes a moment. */
  const take = () => {
    shoot = true;
    note.hold('Saving the picture…');
  };
  /** Draws the frozen moment again at a larger size, saves it as a PNG, and puts the size back. */
  const save = (time: number) => {
    const [budget, detail] = [renderer.pixelBudget, renderer.detail];
    // twice the screen each way, but no more than a 4K frame: the targets for it have to fit in memory
    renderer.supersample = 2;
    renderer.pixelBudget = Math.min(PHOTO_PIXELS, fullPixels() * 4);
    renderer.detail = 1;
    renderer.resize();
    renderer.render(time);
    const [width, height] = [renderer.targets.width, renderer.targets.height];
    const also = taken();
    canvas.toBlob((blob) => {
      if (!blob) return note('The picture could not be saved');
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `hollowtide-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
      // (what is saved is the world alone: the line and the buttons are the page's, not the picture's. The
      // line goes after a moment, as every line does that says what a key has done)
      note(`Saved, ${width} × ${height}, the world alone${also}`);
    }, 'image/png');
    renderer.supersample = 1;
    renderer.pixelBudget = budget;
    renderer.detail = detail;
    renderer.resize();
    resized();
  };

  // ---- its buttons, for where there are no keys; the two that run the moment do so while they are held
  const press = (id: string, act: () => void) => (document.getElementById(id)!.onclick = act);
  press('save', take);
  press('darker', () => expose(-STOP));
  press('brighter', () => expose(STOP));
  press('grid', () => setThirds(!thirds));
  press('focus', () => setFocus(!renderer.softFocus, true));
  press('leave', () => set(false));
  for (const [id, which] of [
    ['earlier', -1],
    ['later', 1],
  ] as const) {
    const button = document.getElementById(id)!;
    button.onpointerdown = () => void (scrub = which);
    button.onpointerup = button.onpointerleave = button.onpointercancel = () => void (scrub = 0);
  }
  addEventListener('keydown', (event) => {
    const code = bound(event.code);
    if (code === 'KeyZ') scrub = -1;
    else if (code === 'KeyX') scrub = 1;
  });
  addEventListener('keyup', (event) => {
    if (/^Key[ZX]$/.test(bound(event.code))) scrub = 0;
  });

  return {
    get on() {
      return on;
    },
    get stops() {
      return stops;
    },
    set,
    key(code) {
      if (code === 'KeyP') set(!on);
      else if (!on) return false;
      else if (code === 'Enter') take();
      else if (code === 'KeyV') expose(-STOP);
      else if (code === 'KeyB') expose(STOP);
      else if (code === 'KeyG') setThirds(!thirds);
      else if (code === 'KeyO') setFocus(!renderer.softFocus, true);
      else return false;
      return true;
    },
    moment: (time, dt) => (on ? Math.max(0, time + dt * scrub * SCRUB_SPEED) : time + dt),
    frame(time) {
      if (!shoot) return;
      shoot = false;
      save(time);
    },
  };
}
