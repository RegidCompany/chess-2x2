// Все настройки игры в одном месте.
export const VER = 'v14';
export const N = 14;
export const ORDER = 'RNBQKBNR';

export const TURN = ['R', 'B', 'Y', 'G'];                 // порядок ходов
export const TEAM = { R: 0, Y: 0, B: 1, G: 1 };           // 0 = люди, 1 = боты
export const OWNER = { R: 0, Y: 1, B: -1, G: -1 };        // 0 = хост, 1 = друг, -1 = бот
export const DIR = { R: [-1, 0], Y: [1, 0], B: [0, 1], G: [0, -1] };

export const NAMES = { R: 'Красные', B: 'Синие', Y: 'Жёлтые', G: 'Зелёные' };
export const COLORS = { R: '#ff5a4f', B: '#4a9dff', Y: '#ffd02b', G: '#2fcf76' };
export const PIECE_NAMES = { P: 'пешка', N: 'конь', B: 'слон', R: 'ладья', Q: 'ферзь', K: 'король' };
export const VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 1000 };

// Бонусы на доске (значки рисуются в js/ui/icons.js)
export const BONUS = {
  shield: { name: 'Щит' },
  freeze: { name: 'Заморозка' },
  time: { name: 'Время' },
};
export const BONUS_EVERY = 5;        // новый бонус примерно раз в столько ходов
export const MAX_BONUSES = 2;        // сколько бонусов может лежать одновременно
export const TIME_BONUS = 30000;     // мс: команда людей подобрала «Время»
export const TIME_PENALTY = 15000;   // мс: боты подобрали «Время»

// Синхронизация игроков, мс
export const HELLO_EVERY = 1500;     // как часто друг сообщает хосту «я здесь, вижу ход №…»
export const HELLO_FAST = 600;       // то же, пока связь не установлена или позиция расходится
export const OFFLINE_AFTER = 7000;   // столько тишины означает, что напарник отключился
export const COUNTDOWN = 3000;       // отсчёт перед стартом партии
export const WIRE_LOG = 4;           // сколько последних ходов передаётся по сети

export const LOG_SIZE = 10;          // сколько последних ходов хранить для анимации у друга
export const BOT_PAUSE = [450, 800]; // пауза бота после окончания анимации, мс
export const SPEEDS = { slow: 1.4, normal: 1, fast: 0.6 };
export const EMOTES = ['👍', '🔥', '😮', '😂', '🙏', '⚠️'];

// Серверы связи (MQTT через WebSocket). Игра подключается ко всем сразу и
// пользуется теми, что отвечают быстрее. Сюда же можно добавить свой сервер.
// У обоих игроков список должен быть одинаковым.
export const BROKERS = [
  { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' },
  { name: 'EMQX Азия', url: 'wss://broker-cn.emqx.io:8084/mqtt' },
  { name: 'HiveMQ', url: 'wss://broker.hivemq.com:8884/mqtt' },
  { name: 'Eclipse', url: 'wss://mqtt.eclipseprojects.io/mqtt' },
  { name: 'Shiftr', url: 'wss://public.cloud.shiftr.io', user: 'public', pass: 'public' },
  { name: 'Mosquitto', url: 'wss://test.mosquitto.org:8081' },
];
