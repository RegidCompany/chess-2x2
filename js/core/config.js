// Все настройки игры в одном месте.
export const VER = 'v10';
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

// Бонусы на доске
export const BONUS = {
  shield: { icon: '🛡️', name: 'Щит' },
  freeze: { icon: '❄️', name: 'Заморозка' },
  time: { icon: '⏱️', name: 'Время' },
};
export const BONUS_EVERY = 5;        // новый бонус примерно раз в столько ходов
export const MAX_BONUSES = 2;        // сколько бонусов может лежать одновременно
export const TIME_BONUS = 30000;     // мс: команда людей подобрала «Время»
export const TIME_PENALTY = 15000;   // мс: боты подобрали «Время»

// Синхронизация игроков, мс
export const HELLO_EVERY = 1200;     // как часто друг сообщает хосту «я здесь, вижу ход №…»
export const OFFLINE_AFTER = 6500;   // столько тишины означает, что напарник отключился
export const COUNTDOWN = 3000;       // отсчёт перед стартом партии

export const LOG_SIZE = 10;          // сколько последних ходов хранить для анимации у друга
export const BOT_PAUSE = [450, 800]; // пауза бота после окончания анимации, мс
export const SPEEDS = { slow: 1.4, normal: 1, fast: 0.6 };
export const EMOTES = ['👍', '🔥', '😮', '😂', '🙏', '⚠️'];

export const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://mqtt.eclipseprojects.io/mqtt',
];
