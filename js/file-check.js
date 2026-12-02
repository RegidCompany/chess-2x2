// Обычный (не модульный) скрипт: подсказывает, если страницу открыли двойным кликом.
if (location.protocol === 'file:') {
  const note = document.createElement('p');
  note.textContent = 'Игру нельзя открыть как файл. Запустите локальный сервер (python -m http.server) или откройте её через GitHub Pages.';
  document.getElementById('app').appendChild(note);
}
