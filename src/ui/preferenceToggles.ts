import type { GameSettings } from '../app/settings';
import { createToggle } from './toggle';

/** What people like for themselves, whatever they play and wherever. */
export type Preferences = Pick<GameSettings, 'tapToConfirm' | 'soundEnabled' | 'musicEnabled'>;

export interface PreferenceHandlers {
  onFlat(isFlat: boolean): void;
  onPreferences(change: Partial<Preferences>): void;
}

/** The switches for how the game looks, sounds and responds on this device. */
export class PreferenceToggles {
  readonly elements: readonly HTMLElement[];
  private readonly flat: ReturnType<typeof createToggle>;
  private readonly sound: ReturnType<typeof createToggle>;
  private readonly music: ReturnType<typeof createToggle>;
  private readonly tapToConfirm: ReturnType<typeof createToggle>;

  constructor({ onFlat, onPreferences }: PreferenceHandlers) {
    this.flat = createToggle('2D Grid', onFlat, 'flat');
    this.sound = createToggle('Sound Effects', (soundEnabled) => onPreferences({ soundEnabled }));
    // Makes a sound of its own.
    this.sound.element.classList.add('sound-toggle');
    this.music = createToggle('Music', (musicEnabled) => onPreferences({ musicEnabled }));
    this.tapToConfirm = createToggle(
      'Tap to Confirm',
      (tapToConfirm) => onPreferences({ tapToConfirm }),
      'confirm',
    );
    const toggles = [this.flat, this.sound, this.music, this.tapToConfirm];
    this.elements = toggles.map(({ element }) => element);
  }

  setFlat(isFlat: boolean) {
    this.flat.input.checked = isFlat;
  }

  setPreferences({ tapToConfirm, soundEnabled, musicEnabled }: Preferences) {
    this.tapToConfirm.input.checked = tapToConfirm;
    this.sound.input.checked = soundEnabled;
    this.music.input.checked = musicEnabled;
  }
}
