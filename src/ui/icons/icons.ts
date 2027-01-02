import arrowDown from '@phosphor-icons/core/assets/bold/arrow-down-bold.svg?raw';
import arrowUp from '@phosphor-icons/core/assets/bold/arrow-up-bold.svg?raw';
import arrows from '@phosphor-icons/core/assets/bold/arrows-down-up-bold.svg?raw';
import shuffle from '@phosphor-icons/core/assets/bold/shuffle-bold.svg?raw';
import angry from '@phosphor-icons/core/assets/duotone/smiley-angry-duotone.svg?raw';
import closed from '@phosphor-icons/core/assets/duotone/barricade-duotone.svg?raw';
import book from '@phosphor-icons/core/assets/duotone/book-open-duotone.svg?raw';
import bomb from '@phosphor-icons/core/assets/duotone/bomb-duotone.svg?raw';
import check from '@phosphor-icons/core/assets/bold/check-bold.svg?raw';
import clap from '@phosphor-icons/core/assets/regular/hands-clapping.svg?raw';
import clapFill from '@phosphor-icons/core/assets/fill/hands-clapping-fill.svg?raw';
import compass from '@phosphor-icons/core/assets/duotone/compass-duotone.svg?raw';
import crown from '@phosphor-icons/core/assets/duotone/crown-duotone.svg?raw';
import cube from '@phosphor-icons/core/assets/duotone/cube-duotone.svg?raw';
import dice from '@phosphor-icons/core/assets/duotone/dice-five-duotone.svg?raw';
import door from '@phosphor-icons/core/assets/duotone/door-open-duotone.svg?raw';
import gear from '@phosphor-icons/core/assets/duotone/gear-six-duotone.svg?raw';
import gift from '@phosphor-icons/core/assets/duotone/gift-duotone.svg?raw';
import lightbulb from '@phosphor-icons/core/assets/duotone/lightbulb-duotone.svg?raw';
import link from '@phosphor-icons/core/assets/bold/link-bold.svg?raw';
import lock from '@phosphor-icons/core/assets/duotone/lock-duotone.svg?raw';
import magnet from '@phosphor-icons/core/assets/duotone/magnet-duotone.svg?raw';
import more from '@phosphor-icons/core/assets/bold/dots-three-bold.svg?raw';
import nut from '@phosphor-icons/core/assets/duotone/nut-duotone.svg?raw';
import pause from '@phosphor-icons/core/assets/duotone/pause-duotone.svg?raw';
import plus from '@phosphor-icons/core/assets/duotone/plus-circle-duotone.svg?raw';
import prohibit from '@phosphor-icons/core/assets/duotone/prohibit-duotone.svg?raw';
import question from '@phosphor-icons/core/assets/duotone/question-duotone.svg?raw';
import shield from '@phosphor-icons/core/assets/duotone/shield-duotone.svg?raw';
import skip from '@phosphor-icons/core/assets/duotone/skip-forward-duotone.svg?raw';
import smiley from '@phosphor-icons/core/assets/duotone/smiley-duotone.svg?raw';
import snowflake from '@phosphor-icons/core/assets/bold/snowflake-bold.svg?raw';
import star from '@phosphor-icons/core/assets/duotone/star-duotone.svg?raw';
import target from '@phosphor-icons/core/assets/duotone/target-duotone.svg?raw';
import trend from '@phosphor-icons/core/assets/bold/trend-up-bold.svg?raw';
import trophy from '@phosphor-icons/core/assets/duotone/trophy-duotone.svg?raw';
import undo from '@phosphor-icons/core/assets/bold/arrow-counter-clockwise-bold.svg?raw';
import users from '@phosphor-icons/core/assets/duotone/users-three-duotone.svg?raw';
import vote from '@phosphor-icons/core/assets/duotone/check-square-duotone.svg?raw';
import wall from '@phosphor-icons/core/assets/duotone/wall-duotone.svg?raw';
import pixelArrowDown from 'pixelarticons/svg/arrow-down.svg?raw';
import pixelArrowUp from 'pixelarticons/svg/arrow-up.svg?raw';
import pixelArrows from 'pixelarticons/svg/sort-vertical.svg?raw';
import pixelShuffle from 'pixelarticons/svg/shuffle.svg?raw';
import pixelBomb from 'pixelarticons/svg/bomb.svg?raw';
import pixelBook from 'pixelarticons/svg/book-open.svg?raw';
import pixelBox from 'pixelarticons/svg/box.svg?raw';
import pixelCancel from 'pixelarticons/svg/cancel.svg?raw';
import pixelCheck from 'pixelarticons/svg/check.svg?raw';
import pixelCompass from 'pixelarticons/svg/compass.svg?raw';
import pixelCrown from 'pixelarticons/svg/crown.svg?raw';
import pixelDoor from 'pixelarticons/svg/door-closed.svg?raw';
import pixelGear from 'pixelarticons/svg/gear.svg?raw';
import pixelGift from 'pixelarticons/svg/gift.svg?raw';
import pixelLightbulb from 'pixelarticons/svg/lightbulb.svg?raw';
import pixelLink from 'pixelarticons/svg/link.svg?raw';
import pixelLock from 'pixelarticons/svg/lock.svg?raw';
import pixelMore from 'pixelarticons/svg/more-horizontal.svg?raw';
import pixelPause from 'pixelarticons/svg/pause.svg?raw';
import pixelQuestion from 'pixelarticons/svg/circle-question.svg?raw';
import pixelShield from 'pixelarticons/svg/shield.svg?raw';
import pixelSkip from 'pixelarticons/svg/forward.svg?raw';
import pixelSnowflake from 'pixelarticons/svg/snowflake.svg?raw';
import pixelStar from 'pixelarticons/svg/star.svg?raw';
import pixelTarget from 'pixelarticons/svg/target.svg?raw';
import pixelTrend from 'pixelarticons/svg/trending-up.svg?raw';
import pixelTrophy from 'pixelarticons/svg/trophy.svg?raw';
import pixelUndo from 'pixelarticons/svg/undo.svg?raw';
import pixelUsers from 'pixelarticons/svg/users.svg?raw';
import pixelVote from 'pixelarticons/svg/checkbox-on.svg?raw';
import pixelWall from 'pixelarticons/svg/wall.svg?raw';
import { PIXELS, drawPixels } from './pixels';
import { BURST, FACES } from './vectors';

/** Every icon as an SVG file, and as a file or a drawing for the pixel art themes. */
const SOURCES = {
  // Controls
  say: [smiley, PIXELS.say],
  pause: [pause, pixelPause],
  undo: [undo, pixelUndo],
  hint: [lightbulb, pixelLightbulb],
  settings: [gear, pixelGear],
  help: [question, pixelQuestion],
  learn: [book, pixelBook],
  done: [check, pixelCheck],
  exit: [door, pixelDoor],
  view: [compass, pixelCompass],
  more: [more, pixelMore],
  order: [arrows, pixelArrows],
  up: [arrowUp, pixelArrowUp],
  down: [arrowDown, pixelArrowDown],
  shuffle: [shuffle, pixelShuffle],
  // Modes, rooms and scores
  party: [gift, pixelGift],
  players: [users, pixelUsers],
  surprise: [dice, PIXELS.dice],
  vote: [vote, pixelVote],
  host: [crown, pixelCrown],
  coHost: [star, pixelStar],
  trophy: [trophy, pixelTrophy],
  captures: [target, pixelTarget],
  comeback: [trend, pixelTrend],
  noMove: [prohibit, pixelCancel],
  secret: [question, pixelQuestion],
  heldBack: [lock, pixelLock],
  // Power-ups
  double: [plus, PIXELS.double],
  fuse: [bomb, pixelBomb],
  steal: [magnet, PIXELS.steal],
  shield: [shield, pixelShield],
  grounded: [link, pixelLink],
  scatter: [dice, PIXELS.dice],
  skip: [skip, pixelSkip],
  // Zones and special cells
  closed: [closed, PIXELS.closed],
  clear: [wall, pixelWall],
  freeze: [snowflake, pixelSnowflake],
  unstable: [BURST, PIXELS.burst],
  sturdy: [nut, PIXELS.sturdy],
  block: [cube, pixelBox],
  chain: [BURST, PIXELS.burst],
  // Emotes
  laugh: [FACES.laugh, PIXELS.laugh],
  cool: [FACES.cool, PIXELS.cool],
  wow: [FACES.wow, PIXELS.wow],
  cry: [FACES.cry, PIXELS.cry],
  angry: [angry, PIXELS.angry],
  // The hands are filled in completely, like the faces.
  clap: [clapFill.replace('<path', '<path class="tint"') + clap, PIXELS.clap],
} satisfies Record<string, [vector: string, pixel: string]>;

export type IconName = keyof typeof SOURCES;

/** These are yellow, with dark lines. */
const FACE_NAMES: readonly IconName[] = ['say', 'laugh', 'cool', 'wow', 'cry', 'angry', 'clap'];
const GOLD_NAMES: readonly IconName[] = ['hint', 'host', 'coHost', 'trophy'];

const ICONS = new Map(
  Object.entries(SOURCES).map(([name, [vector, pixel]]) => [name, createIcon(name as IconName, vector, pixel)]),
);

/**
 * The markup of an icon. It has the drawing of both packs, and the style sheet shows the one that
 * suits the theme. Icons are hidden from screen readers, so whatever has only an icon needs a label.
 */
export function icon(name: IconName): string {
  return ICONS.get(name)!;
}

/** Turns names in curly brackets, as in "Tap {hint}", into icons. Only for the game's own texts. */
export function withIcons(text: string): string {
  return text.replace(/\{(\w+)\}/g, (_, name: IconName) => icon(name));
}

function createIcon(name: IconName, vector: string, pixel: string): string {
  const isFace = FACE_NAMES.includes(name);
  const color = isFace ? ' face' : GOLD_NAMES.includes(name) ? ' gold' : '';
  const isDrawing = !pixel.includes('<svg');
  const { size, content } = isDrawing ? drawPixels(pixel) : { size: 24, content: getContent(pixel) };
  return (
    `<span class="icon${color}" aria-hidden="true">` +
    `<svg class="vector" viewBox="0 0 256 256">${getContent(vector)}</svg>` +
    `<svg class="pixels" viewBox="0 0 ${size} ${size}">${content}</svg>` +
    '</span>'
  );
}

/** What is inside an SVG file. The vector pack fills areas with a fifth of the colour. */
function getContent(svg: string): string {
  return svg
    .replace(/<\/?svg[^>]*>/g, '')
    .replaceAll('opacity="0.2"', 'class="tint"')
    .trim();
}
