// What the page says: the lines at the bottom of the picture, and what goes on the loading bar. Kept in one
// place so that they can be read together, and so that every one that names a key names it as it now is.
import { keyName } from '../config/keys';

let named = (action: string): string => keyName(action);
/**
 * What the key for an action is called just now (an action is known by its usual key's code: config/keys.ts).
 * Keys can be chosen, and what the page says names them as they are.
 */
export const cap = (action: string): string => named(action);
/** From now on keys are named by this (once the settings, which know the chosen ones, have been read). */
export const nameKeysBy = (name: (action: string) => string): void => void (named = name);

export const coarse = (): boolean => matchMedia('(pointer: coarse)').matches;
/** Has the system been asked for less motion? Then the tour flies at half its pace, and says that it moves. */
export const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What the loading bar says while each stage of world generation runs. */
export const LOADING = {
  density: 'Sculpting the seabed…',
  terrain: 'Carving canyons…',
  plants: 'Growing kelp…',
  rocks: 'Scattering rocks and corals…',
} as const;

// (it names the setting it has changed, so that it can be found and changed back)
export const THIRTY = 'Thirty frames a second is what this machine holds here: Picture is now Sharp, in the panel';
export const LINK_COPIED = 'A link to this view is copied';
export const LINK_IN_BAR = 'A link to this view is in the address bar';

const photoKeys = () =>
  `Photo: the moment stands still · ${cap('KeyZ')} ${cap('KeyX')} run it · ${cap('KeyV')} ${cap('KeyB')} light · ` +
  `${cap('KeyG')} grid · ${cap('KeyO')} focus · Enter saves · ${cap('KeyP')} returns`;
/** What photo mode says of itself: the keys, or for fingers (which have a button for each) what the buttons are. */
export const photoHint = (): string =>
  coarse() ? 'Photo: the moment stands still · ◀ ▶ run it · ☼ light · # grid · ◎ focus' : photoKeys();

/** What the tour says as it begins: how to take over, with keys or with a finger. */
export const tourHint = (): string =>
  (calm() ? 'A slow tour of the hollow: the view moves by itself. ' : 'A tour of the hollow. ') +
  (coarse() ? 'Hold a finger on the picture to take over' : 'Any swimming key takes over');
export const TOUR_OVER = 'The tour is over: swim on from here';
/** Said once, the first time the whale comes down into the hall while she has not been found yet. */
export const WHALE_COMING = 'Something large is coming down into the canyon';

/** Said when a gamepad is first heard from. */
export const PAD_KEYS =
  'Gamepad: sticks swim and look · RT scooter · LB and RB down and up · Y lamp · A or Start the panel';
/** And when a gamepad opens the panel: how it is worked from there. */
export const PAD_PANEL = 'Gamepad: the d-pad or the left stick moves · A presses · B closes';

/** What the six viewpoints look at (keys 1 to 6), said when a key goes to one. */
export const PLACES = [
  "The whale's tail",
  'The wreck',
  'The kelp forest',
  'The sponge garden',
  'The canopy',
  'The meadow',
];
/** Said while the pointer or the focus is on a detail level that is not the current one. */
export const REMAKES = 'Changing this makes the world again: a few seconds';

/** What a first dive is told once the eyes are open, a line at a time: for hands on keys, and for fingers. */
export const firstDive = (classic: boolean): string[] =>
  coarse()
    ? [
        'Hold a finger down to swim · slide it to look around',
        `A second finger ${classic ? 'goes faster' : 'brings up a scooter'}`,
        '≡ opens the panel: settings, a tour, photo mode',
      ]
    : [
        `${cap('KeyW')} ${cap('KeyA')} ${cap('KeyS')} ${cap('KeyD')} swim · the mouse or the arrow keys look around`,
        `${cap('ShiftLeft')} ${classic ? 'goes faster' : 'brings up a scooter'} · ${cap('KeyQ')} and ${cap('KeyE')} go down and up`,
        'Esc opens the panel: settings, a tour, photo mode, all the keys',
      ];
export const classicOn = (): string => `Classic glide: no arms, steady speed. ${cap('KeyC')} brings the arms back`;
export const classicOff = (): string => `Swimming with arms. ${cap('KeyC')} switches to the classic glide`;
