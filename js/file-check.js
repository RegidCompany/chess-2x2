// Обычный (не модульный) скрипт: подсказывает, если страницу открыли двойным кликом.
if (location.protocol === 'file:') {
  document.getElementById('msg').textContent =
    'Игру нельзя открыть как файл. Запустите локальный сервер (python -m http.server) или откройте её через GitHub Pages.';
}
