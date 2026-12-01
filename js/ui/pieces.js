// Внешний вид фигур (SVG) и цветные градиенты для них.
const SHAPES = {
  P: '<circle cx="12" cy="7" r="3.4"/><path d="M7.5 20.5c0-4.5 1.8-6.2 4.5-8 2.7 1.8 4.5 3.5 4.5 8z"/>',
  R: '<path d="M6 20.5V18h12v2.5zM7 18l1-8h8l1 8zM6 10V5h2.4v1.8h2V5h3.2v1.8h2V5H18v5z"/>',
  N: '<path d="M7 20.5v-2.5c0-5 2-8 6-10l-1-3 3.5 2c2 1.5 3 4 3 7.5v6z"/>',
  B: '<path d="M12 3a2 2 0 011 3.7c2.7 1.8 4 4.5 3 7.3H8c-1-2.8.3-5.5 3-7.3A2 2 0 0112 3zM6.5 20.5V17h11v3.5z"/><path d="M10.4 11.4l3.4-3.4" fill="none" stroke-width="1.7" stroke-linecap="round"/>',
  Q: '<path d="M5 9l3.2 6L12 6l3.8 9L19 9l-1.2 9H6.2zM6 20.5V19h12v1.5z"/><circle cx="5" cy="8" r="1.6"/><circle cx="12" cy="5" r="1.6"/><circle cx="19" cy="8" r="1.6"/>',
  K: '<path d="M11 3h2v2h2v2h-2v2.2c3.5.8 5.5 3.5 5.5 6.3v3h-13v-3c0-2.8 2-5.5 5.5-6.3V7H9V5h2z"/>',
};
const SHADES = {
  R: ['#ff8a7d', '#c4261d'],
  B: ['#7cc0ff', '#1b64c4'],
  Y: ['#ffe97a', '#dfa200'],
  G: ['#66e6a0', '#0f8a48'],
};

export const pieceSVG = (type, color) =>
  `<svg viewBox="0 0 24 24" data-t="${type}" fill="url(#grad${color})" aria-hidden="true">${SHAPES[type]}</svg>`;

export function installGradients() {
  const defs = Object.entries(SHADES).map(([k, [a, b]]) =>
    `<linearGradient id="grad${k}" x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`).join('');
  document.body.insertAdjacentHTML('afterbegin',
    `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${defs}</defs></svg>`);
}
