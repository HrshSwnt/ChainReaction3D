import type { GameSettings } from '../app/settings';
import { createToggle } from './toggle';

/** What people like for themselves, whatever they play and wherever. */
export type Preferences = Pick<GameSettings, 'tapToConfirm' | 'soundEnabled'>;

export interface PreferenceHandlers {
  onFlat(isFlat: boolean): void;
  onPreferences(change: Partial<Preferences>): void;
}

/** The switches for how the game looks, sounds and responds on this device. */
export class PreferenceToggles {
  readonly elements: readonly HTMLElement[];
  private readonly flat: ReturnType<typeof createToggle>;
  private readonly sound: ReturnType<typeof createToggle>;
  private readonly tapToConfirm: ReturnType<typeof createToggle>;

  constructor({ onFlat, onPreferences }: PreferenceHandlers) {
    this.flat = createToggle('2D Grid', onFlat);
    this.sound = createToggle('Sound Effects', (soundEnabled) => onPreferences({ soundEnabled }));
    this.tapToConfirm = createToggle('Tap to Confirm', (tapToConfirm) =>
      onPreferences({ tapToConfirm }),
    );
    this.elements = [this.flat, this.sound, this.tapToConfirm].map(({ element }) => element);
  }

  setFlat(isFlat: boolean) {
    this.flat.input.checked = isFlat;
  }

  setPreferences({ tapToConfirm, soundEnabled }: Preferences) {
    this.tapToConfirm.input.checked = tapToConfirm;
    this.sound.input.checked = soundEnabled;
  }
}
