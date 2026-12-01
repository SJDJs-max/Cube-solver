const paths = {
  copy: '<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M15 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  clear: '<path d="m15 3 6 6-11 11H5l-3-3L15 3Z M9 9l6 6 M10 20h11"/>',
  close: '<path d="M18 6 6 18 M6 6l12 12"/>',
  undo: '<path d="M9 14 4 9l5-5 M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5 M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  random: '<path d="M3 6h3c5 0 7 12 12 12h3 M17 14l4 4-4 4 M3 18h3c2 0 4-3 6-6s4-6 6-6h3 M17 2l4 4-4 4"/>',
  play: '<path d="m8 4 12 8-12 8V4Z"/>',
  pause: '<path d="M8 4v16 M16 4v16"/>',
  stop: '<rect x="5" y="5" width="14" height="14" rx="2"/>',
  search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  spark: '<path d="m12 2 2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6L12 2Z"/>',
  previous: '<path d="m14 5-7 7 7 7"/>',
  next: '<path d="m10 5 7 7-7 7"/>',
  history: '<path d="M3 11a9 9 0 1 1 3 8 M3 4v7h7 M12 7v5l3 2"/>',
  back: '<path d="m9 5-6 6 6 6 M3 11h11a6 6 0 0 1 6 6v3"/>',
  export: '<path d="M12 3v12 m-5-5 5 5 5-5 M4 15v5h16v-5"/>',
  branch: '<circle cx="6" cy="6" r="2.2"/><circle cx="18" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><path d="M6 8.2v7.6 M18 8.2c0 4.8-6 4.8-12 4.8"/>',
  focus: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2v3 M12 19v3 M2 12h3 M19 12h3"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="3 3"/>',
  chart: '<path d="M3 3v18h18"/><circle cx="8" cy="15" r="1.7"/><circle cx="12.5" cy="11" r="1.7"/><circle cx="17.5" cy="7.5" r="1.7"/>',
  compare: '<path d="M4 7h8 M4 12h5 M4 17h8 M16 7l4 5-4 5"/>',
  practice: '<path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94M2 2l20 20"/>',
  moon: '<path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 M17.5 17.5 19 19 M5 19l1.5-1.5 M17.5 6.5 19 5"/>',
};
export function icon(name) {
  return `<svg class="ui-icon" data-icon="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || paths.check}</svg>`;
}
export function buttonContent(button, text, name) {
  button.replaceChildren();
  button.insertAdjacentHTML('afterbegin', icon(name));
  if (text) { const span = document.createElement('span'); span.textContent = text; button.appendChild(span); }
}
