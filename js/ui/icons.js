// Все значки интерфейса: один стиль линий для кнопок и бонусов.
const PATHS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  pin: '<path d="M12 21s-6.5-5.600-6.5-11a6.500 6.500 0 0 1 13 0c0 5.400-6.500 11-6.500 11z"/><circle cx="12" cy="10" r="2.3"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8 14.500c1 1.300 2.400 2 4 2s3-.7 4-2M9 9.500h.01M15 9.500h.01"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M5 12v8h14v-8"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  shield: '<path d="M12 3l7 3v5.500c0 4.500-3 8-7 9.500-4-1.500-7-5-7-9.500V6z"/>',
  freeze: '<path d="M12 3v18M4.200 7.500l15.600 9M4.200 16.500l15.600-9M9.500 4.500L12 7l2.500-2.500M9.500 19.500L12 17l2.500 2.500"/>',
  time: '<circle cx="12" cy="13.500" r="7.500"/><path d="M12 10v3.500l2.500 2M9.500 2.500h5"/>',
  knife: '<path d="M5 19L17 5c1.500 3 .5 7-3 9.500L7 19z"/><path d="M5 19l-1.500 1.500"/>',
  pistol: '<path d="M3 8h13l2 2h3v3h-6l-1 3h-4l1-3H8l-1 3H4z"/>',
  bazooka: '<rect x="2" y="9" width="17" height="5" rx="2"/><path d="M19 8l3-2v10l-3-2M7 14v4h3"/>',
  bomb: '<circle cx="11" cy="14" r="6"/><path d="M15 9.500l2.500-2.500M18 4l.5 1.500M20.500 6.500L19 7"/>',
  cube: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9z"/><path d="M4 7.500l8 4.500 8-4.500M12 12v9"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  rotl: '<path d="M4 12a8 8 0 1 0 3-6.200M4 4v4h4"/>',
  rotr: '<path d="M20 12a8 8 0 1 1-3-6.200M20 4v4h-4"/>',
  top: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>',
  reset: '<circle cx="12" cy="12" r="8"/><path d="M12 8l2.500 4-2.500 4-2.500-4z"/>',
};

export const icon = (name) =>
  `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;

export function installIcons(root = document) {
  for (const el of root.querySelectorAll('[data-icon]')) el.insertAdjacentHTML('afterbegin', icon(el.dataset.icon));
}
