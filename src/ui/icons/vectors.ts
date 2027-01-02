/** Icons that the vector pack lacks, drawn to match it. */
const LINE = 'fill="none" stroke="currentColor" stroke-width="16" stroke-linecap="round"';

const EYES = '<circle cx="92" cy="108" r="12"/><circle cx="164" cy="108" r="12"/>';

const face = (features: string) => `
  <circle class="tint" cx="128" cy="128" r="96"/>
  <circle cx="128" cy="128" r="96" ${LINE}/>
  ${features}`;

export const FACES = {
  laugh: face(`
    <path ${LINE} d="M72 112a18 18 0 0 1 36 0M148 112a18 18 0 0 1 36 0"/>
    <path d="M78 136h100a50 50 0 0 1-100 0z"/>`),
  cool: face(`
    <path d="M56 88h144v20a30 30 0 0 1-60 4h-24a30 30 0 0 1-60-4z"/>
    <path ${LINE} d="M96 168a44 44 0 0 0 64 0"/>`),
  wow: face(`${EYES}<ellipse cx="128" cy="168" rx="20" ry="26"/>`),
  cry: face(`${EYES}
    <path ${LINE} d="M100 180a36 36 0 0 1 56 0"/>
    <path class="tear" d="M180 126c16 20 20 30 20 38a20 20 0 0 1-40 0c0-8 4-18 20-38z"/>`),
};

/** A star with eight points, like a flash in a comic. */
export const BURST = (() => {
  const points = Array.from({ length: 16 }, (_, i) => {
    const radius = i % 2 === 0 ? (i % 4 === 0 ? 104 : 88) : 50;
    const angle = (i * Math.PI) / 8;
    return [Math.sin(angle), -Math.cos(angle)].map((v) => Math.round(128 + v * radius)).join(' ');
  });
  const path = `M${points.join('L')}z`;
  return `<path class="tint" d="${path}"/><path ${LINE} stroke-linejoin="round" d="${path}"/>`;
})();
