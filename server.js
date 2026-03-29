const express = require('express');
const multer  = require('multer');
const path    = require('path');
const fs      = require('fs');
const { v4: uuidv4 } = require('uuid');

const app  = express();
const PORT = 3000;

// ─── Paths ────────────────────────────────────────────────────────────────────
const DATA_DIR    = path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(__dirname, 'public', 'uploads');

// ─── Thread types ─────────────────────────────────────────────────────────────
const THREAD_TYPES = {
  undefined:  { label: 'Неопределённый',   emoji: '❓', color: '#888888' },
  life:       { label: 'Истории из жизни', emoji: '📖', color: '#2a7a3a' },
  games:      { label: 'Игры',             emoji: '🎮', color: '#1a5fa8' },
  discussion: { label: 'Обсуждение',       emoji: '💬', color: '#7a5a00' },
  horror:     { label: 'Страшные истории', emoji: '👻', color: '#6a1a9a' },
  dark:       { label: 'Мрак',             emoji: '🌑', color: '#333333' },
  donate:     { label: 'Задонатить',       emoji: '💰', color: '#b8750a' },
};

// ─── Boards ───────────────────────────────────────────────────────────────────
const BOARDS = {
  b: { name: 'Random',  desc: 'Всё подряд' },
  g: { name: 'Игры',    desc: 'Видеоигры, настолки, всё игровое' },
  s: { name: 'Истории', desc: 'Истории, крипипаста, жизненные рассказы' },
  t: { name: 'Тех',     desc: 'Технологии и программирование' },
};

// ─── Init dirs ────────────────────────────────────────────────────────────────
if (!fs.existsSync(DATA_DIR))    fs.mkdirSync(DATA_DIR);
if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
Object.keys(BOARDS).forEach(b => {
  const f = path.join(DATA_DIR, `${b}.json`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, '[]');
});

// ─── Multer ───────────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (_, __, cb) => cb(null, UPLOADS_DIR),
  filename:    (_, file, cb) => cb(null, uuidv4() + path.extname(file.originalname).toLowerCase()),
});
const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, file, cb) => {
    const ok = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
    ok.includes(path.extname(file.originalname).toLowerCase())
      ? cb(null, true)
      : cb(new Error('Только изображения: jpg, png, gif, webp'));
  },
});

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// ─── Helpers ──────────────────────────────────────────────────────────────────
function boardFile(b)    { return path.join(DATA_DIR, `${b}.json`); }
function loadBoard(b)    { try { return JSON.parse(fs.readFileSync(boardFile(b), 'utf8')); } catch { return []; } }
function saveBoard(b, d) { fs.writeFileSync(boardFile(b), JSON.stringify(d, null, 2)); }
function validBoard(b)   { return Object.keys(BOARDS).includes(b); }
function postNum()       { return Math.floor(100000000 + Math.random() * 900000000); }

// ─── API ──────────────────────────────────────────────────────────────────────

app.get('/api/boards',       (_, res) => res.json(BOARDS));
app.get('/api/thread-types', (_, res) => res.json(THREAD_TYPES));

// GET all threads (with optional ?type= filter)
app.get('/api/:board/threads', (req, res) => {
  if (!validBoard(req.params.board)) return res.status(404).json({ error: 'Доска не найдена.' });
  const { type } = req.query;
  let list = loadBoard(req.params.board).sort((a, b) => new Date(b.bumpedAt) - new Date(a.bumpedAt));
  if (type && type !== 'all') list = list.filter(t => t.threadType === type);
  res.json(list);
});

// GET single thread
app.get('/api/:board/threads/:id', (req, res) => {
  if (!validBoard(req.params.board)) return res.status(404).json({ error: 'Доска не найдена.' });
  const threads = loadBoard(req.params.board);
  const t = threads.find(t => t.id === req.params.id);
  if (!t) return res.status(404).json({ error: 'Тред не найден.' });
  t.views = (t.views || 0) + 1;
  saveBoard(req.params.board, threads.map(x => x.id === t.id ? t : x));
  res.json(t);
});

// POST create thread
app.post('/api/:board/threads', upload.single('image'), (req, res) => {
  if (!validBoard(req.params.board)) return res.status(404).json({ error: 'Доска не найдена.' });
  const { subject, name, comment, threadType } = req.body;
  if (!comment || !comment.trim()) return res.status(400).json({ error: 'Комментарий обязателен.' });

  const type    = THREAD_TYPES[threadType] ? threadType : 'undefined';
  const threads = loadBoard(req.params.board);
  const n       = new Date().toISOString();

  const thread = {
    id:         uuidv4(),
    postNumber: postNum(),
    threadType: type,
    subject:    (subject || '').trim().slice(0, 100),
    name:       (name    || '').trim().slice(0, 50) || 'Anonymous',
    comment:    comment.trim().slice(0, 2000),
    image:      req.file ? `/uploads/${req.file.filename}` : null,
    createdAt:  n,
    bumpedAt:   n,
    views:      0,
    likes:      0,
    replies:    [],
    replyCount: 0,
  };

  threads.unshift(thread);
  if (threads.length > 100) threads.pop();
  saveBoard(req.params.board, threads);
  res.json(thread);
});

// POST reply
app.post('/api/:board/threads/:id/reply', upload.single('image'), (req, res) => {
  if (!validBoard(req.params.board)) return res.status(404).json({ error: 'Доска не найдена.' });
  const { name, comment } = req.body;
  if (!comment || !comment.trim()) return res.status(400).json({ error: 'Комментарий обязателен.' });

  const threads = loadBoard(req.params.board);
  const thread  = threads.find(t => t.id === req.params.id);
  if (!thread) return res.status(404).json({ error: 'Тред не найден.' });

  const n = new Date().toISOString();
  thread.replies.push({
    id:         uuidv4(),
    postNumber: postNum(),
    name:       (name || '').trim().slice(0, 50) || 'Anonymous',
    comment:    comment.trim().slice(0, 2000),
    image:      req.file ? `/uploads/${req.file.filename}` : null,
    createdAt:  n,
  });
  thread.replyCount = thread.replies.length;
  thread.bumpedAt   = n;
  saveBoard(req.params.board, threads);
  res.json(thread.replies[thread.replies.length - 1]);
});

// POST like
app.post('/api/:board/threads/:id/like', (req, res) => {
  if (!validBoard(req.params.board)) return res.status(404).json({ error: 'Доска не найдена.' });
  const threads = loadBoard(req.params.board);
  const thread  = threads.find(t => t.id === req.params.id);
  if (!thread) return res.status(404).json({ error: 'Тред не найден.' });
  thread.likes = (thread.likes || 0) + 1;
  saveBoard(req.params.board, threads);
  res.json({ likes: thread.likes });
});

// ─── Error handler ────────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  res.status(400).json({ error: err.message });
});

app.listen(PORT, () => {
  console.log(`\n╔══════════════════════════════════╗`);
  console.log(`║   Chanboard — запущен            ║`);
  console.log(`║   http://localhost:${PORT}          ║`);
  console.log(`╚══════════════════════════════════╝\n`);
});
