const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const app = express();
const PORT = process.env.PORT || 8090;

// 后台统一密码：优先读取环境变量 HPA_PASSWORD，未配置时使用默认值
const ADMIN_PASSWORD = process.env.HPA_PASSWORD || 'zzp0815';
// 社团负责人（head）尚未单独设密码时使用的默认口令
const CLUB_DEFAULT_PASSWORD = process.env.CLUB_PASSWORD || 'club2026';

// 年级班级清单（前后台共用，避免出现 G91G / G9IG 这种两套写法）
const CLASSES = ['G9A', 'G9B', 'G9IG', 'G10A', 'G10B', 'G11A', 'G11B', 'G12'];

// 中间件配置
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'views')));
app.use(express.static(path.join(__dirname, 'public')));

// 数据文件统一放在 data 目录，避免和静态资源混在一起；首次启动自动从根目录迁移旧数据
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

['proposals.json', 'posts.json', 'news.json', 'clubs.json', 'clubArticles.json'].forEach((name) => {
  const legacyPath = path.join(__dirname, name);
  const targetPath = path.join(DATA_DIR, name);
  if (fs.existsSync(legacyPath) && !fs.existsSync(targetPath)) {
    fs.copyFileSync(legacyPath, targetPath);
  }
});

// 辅助函数：通用 JSON 文件读写工具
const readJSONFile = (filename) => {
  const filePath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify([]));
  }
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data) || [];
  } catch (err) {
    // 主文件损坏时回退到上一次写入的备份，避免历史数据被静默清空
    try {
      const backup = JSON.parse(fs.readFileSync(`${filePath}.bak`, 'utf8'));
      return backup || [];
    } catch (e) {
      return [];
    }
  }
};

const writeJSONFile = (filename, data) => {
  const filePath = path.join(DATA_DIR, filename);
  const tmpPath = `${filePath}.tmp`;
  // 先写临时文件再原子替换，并保留上一版备份，避免断电/并发写出半截 JSON
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  if (fs.existsSync(filePath)) fs.copyFileSync(filePath, `${filePath}.bak`);
  fs.renameSync(tmpPath, filePath);
};

// 社区数据历史上有 posts.json 与 community.json 两份，这里统一读写，保证两者一致
const readPosts = () => {
  const posts = readJSONFile('posts.json');
  if (posts.length) return posts;
  return readJSONFile('community.json');
};

const writePosts = (list) => {
  writeJSONFile('posts.json', list);
  writeJSONFile('community.json', list);
};

const nowString = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// ==================== 0. 登录鉴权（服务端会话） ====================
// 会话只存在服务端内存，浏览器只拿到一个随机 token；账号密码不再写在前端
const sessions = new Map(); // token -> { role, className, expires }
const SESSION_TTL = 12 * 60 * 60 * 1000; // 12 小时
const loginFailures = new Map(); // ip -> { count, until }

const parseCookies = (req) => {
  const raw = req.headers.cookie || '';
  return raw.split(';').reduce((acc, part) => {
    const idx = part.indexOf('=');
    if (idx > -1) acc[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
    return acc;
  }, {});
};

const currentSession = (req) => {
  const token = parseCookies(req).hpa_session;
  if (!token) return null;
  const record = sessions.get(token);
  if (!record) return null;
  if (record.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return { token, ...record };
};

const attachUser = (req, res, next) => {
  req.session = currentSession(req);
  next();
};
app.use(attachUser);

const requireAuth = (...roles) => (req, res, next) => {
  if (!req.session) {
    return res.status(401).json({ success: false, message: '请先登录' });
  }
  if (roles.length && !roles.includes(req.session.role)) {
    return res.status(403).json({ success: false, message: '当前账号无权访问该资源' });
  }
  next();
};

const canAccessClass = (session, className) => {
  if (!session) return false;
  if (session.role === 'super') return true;
  return (session.className || '').toUpperCase() === String(className || '').toUpperCase();
};

const issueSession = (res, payload) => {
  const token = crypto.randomUUID();
  sessions.set(token, { ...payload, expires: Date.now() + SESSION_TTL });
  res.cookie('hpa_session', token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL
  });
  return token;
};

const checkLoginThrottle = (req) => {
  const ip = req.ip || 'unknown';
  const record = loginFailures.get(ip);
  if (record && record.until > Date.now()) {
    return Math.ceil((record.until - Date.now()) / 1000);
  }
  return 0;
};

const recordLoginFailure = (req) => {
  const ip = req.ip || 'unknown';
  const record = loginFailures.get(ip) || { count: 0, until: 0 };
  record.count += 1;
  if (record.count >= 5) {
    record.until = Date.now() + 10 * 60 * 1000; // 连续错 5 次锁 10 分钟
    record.count = 0;
  }
  loginFailures.set(ip, record);
};

// 教师 / 总管理员 / 宣传部 登录
app.post('/api/auth/login', (req, res) => {
  const lockedFor = checkLoginThrottle(req);
  if (lockedFor) {
    return res.status(429).json({ success: false, message: `尝试过于频繁，请 ${lockedFor} 秒后再试` });
  }

  const user = String((req.body || {}).user || '').trim();
  const pass = String((req.body || {}).pass || '');

  const lower = user.toLowerCase();

  // 社团负责人登录：账号 = 社团 id（如 business / mun / basketball）
  const clubs = readJSONFile('clubs.json');
  const asClub = clubs.find((c) => String(c.id).toLowerCase() === lower);
  if (asClub) {
    const expected = asClub.headPassword || CLUB_DEFAULT_PASSWORD;
    if (pass !== expected) {
      recordLoginFailure(req);
      return res.status(401).json({ success: false, message: '社团密码错误' });
    }
    issueSession(res, { role: 'club', className: asClub.id, clubId: asClub.id });
    return res.json({ success: true, role: 'club', clubId: asClub.id, displayName: asClub.nameZh || asClub.id });
  }

  if (pass !== ADMIN_PASSWORD) {
    recordLoginFailure(req);
    return res.status(401).json({ success: false, message: '密码错误' });
  }

  if (lower === 'super') {
    issueSession(res, { role: 'super', className: 'ALL' });
    return res.json({ success: true, role: 'super', className: 'ALL', displayName: 'SUPER 总管理员' });
  }
  if (lower === 'media') {
    issueSession(res, { role: 'media', className: '' });
    return res.json({ success: true, role: 'media', className: '', displayName: '宣传部' });
  }

  const asClass = user.toUpperCase();
  if (!CLASSES.includes(asClass)) {
    return res.status(400).json({ success: false, message: '账号不存在，请使用班级代码（如 G11A）、super 或 media' });
  }

  issueSession(res, { role: 'teacher', className: asClass });
  res.json({ success: true, role: 'teacher', className: asClass, displayName: `${asClass} 班主任` });
});

// 学生按班级查阅本班提案
app.post('/api/auth/student-login', (req, res) => {
  const lockedFor = checkLoginThrottle(req);
  if (lockedFor) {
    return res.status(429).json({ success: false, message: `尝试过于频繁，请 ${lockedFor} 秒后再试` });
  }

  const userClass = String((req.body || {}).userClass || '').toUpperCase();
  const pass = String((req.body || {}).pass || '');

  if (pass !== ADMIN_PASSWORD) {
    recordLoginFailure(req);
    return res.status(401).json({ success: false, message: '验证密码不正确' });
  }
  if (!CLASSES.includes(userClass)) {
    return res.status(400).json({ success: false, message: '请选择有效的班级' });
  }

  issueSession(res, { role: 'student', className: userClass });
  res.json({ success: true, role: 'student', className: userClass });
});

app.post('/api/auth/logout', (req, res) => {
  const session = currentSession(req);
  if (session) sessions.delete(session.token);
  res.clearCookie('hpa_session', { path: '/' });
  res.json({ success: true });
});

app.get('/api/auth/me', (req, res) => {
  if (!req.session) return res.status(401).json({ success: false });
  res.json({
    success: true,
    role: req.session.role,
    className: req.session.className,
    clubId: req.session.clubId || null
  });
});

// ==================== 图片上传配置（发布新闻封面） ====================
const uploadDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.png';
    // 文件名只用时间戳 + 随机串，避免中文文件名在 URL 里变成乱码
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext.toLowerCase()}`);
  }
});

const IMAGE_LIMIT = 2 * 1024 * 1024;          // 单张图片 2MB
const VIDEO_LIMIT = 20 * 1024 * 1024;         // 单个视频 20MB

const upload = multer({
  storage,
  limits: { fileSize: IMAGE_LIMIT },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype)) {
      return cb(new Error('只允许上传图片文件'));
    }
    cb(null, true);
  }
});

// 社团动态：允许图片与短视频
const clubUpload = multer({
  storage,
  limits: { fileSize: VIDEO_LIMIT },
  fileFilter: (req, file, cb) => {
    if (!/^(image|video)\//.test(file.mimetype)) {
      return cb(new Error('只允许上传图片或视频文件'));
    }
    cb(null, true);
  }
});

// 富文本白名单清洗：保留加粗 / 斜体 / 下划线 / 高亮 / 段落 / 列表，其余标签与属性全部丢弃
function sanitizeRich(input) {
  let s = String(input || '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const allowed = new Set(['b', 'strong', 'i', 'em', 'u', 'mark', 'br', 'p', 'div', 'ul', 'ol', 'li', 'span', 'h3', 'h4']);
  s = s.replace(/<\/?([a-zA-Z0-9]+)([^>]*)>/g, (m, rawTag, attrs) => {
    const tag = String(rawTag).toLowerCase();
    const closing = m.startsWith('</');
    if (!allowed.has(tag)) return '';
    if (closing) return `</${tag}>`;
    if (tag === 'br') return '<br>';
    if (tag === 'span') {
      const styleMatch = attrs.match(/style\s*=\s*"([^"]*)"/i) || attrs.match(/style\s*=\s*'([^']*)'/i);
      if (!styleMatch) return '<span>';
      const safe = styleMatch[1]
        .split(';')
        .map((d) => d.trim())
        .filter((d) => /^(background(-color)?|color|font-weight)\s*:/i.test(d))
        .filter((d) => !/url\(|expression|javascript:/i.test(d));
      return safe.length ? `<span style="${safe.join(';')}">` : '<span>';
    }
    return `<${tag}>`;
  });
  return s.trim();
}

// ==================== 1. 学生提案与工单系统接口 ====================

// 获取提案列表：按登录身份自动收窄范围（学生只能看本班，班主任看本班，super 全看）
app.get('/api/proposals', requireAuth(), (req, res) => {
  let proposals = readJSONFile('proposals.json');
  const role = req.session.role;

  if (role === 'super') {
    const className = req.query.className;
    if (className && className !== 'ALL') {
      proposals = proposals.filter((p) => (p.className || '').toUpperCase() === className.toUpperCase());
    }
  } else if (role === 'teacher' || role === 'student') {
    proposals = proposals.filter((p) => (p.className || '').toUpperCase() === req.session.className.toUpperCase());
  } else {
    return res.status(403).json({ success: false, message: '当前账号无权访问该资源' });
  }

  res.json(proposals);
});

// 提交新提案（公开接口，不需要登录；兼容 description / contact / anonymous 与旧版字段）
app.post('/api/proposals', (req, res) => {
  const proposals = readJSONFile('proposals.json');
  const body = req.body || {};
  const anonymous = body.anonymous === true || body.anonymous === 'true';
  const newProposal = {
    id: Date.now(),
    className: body.className || '未指定班级',
    category: body.category || '校园建议',
    title: String(body.title || '无标题').slice(0, 120),
    content: String(body.content || body.description || '').slice(0, 2000),
    contact: anonymous ? '' : String(body.contact || ''),
    author: anonymous ? '匿名同学' : '实名同学',
    anonymous,
    feedback: '',
    status: '待处理',
    date: nowString()
  };
  proposals.unshift(newProposal);
  writeJSONFile('proposals.json', proposals);
  res.json({ success: true, proposal: newProposal });
});

// 按班级查询提案（student-view.html 使用；必须登录且只能查本班）
app.post('/api/admin/proposals', requireAuth('student', 'teacher', 'super'), (req, res) => {
  const userClass = String((req.body || {}).userClass || '').toUpperCase();
  if (!userClass) {
    return res.status(400).json({ success: false, message: '缺少班级参数' });
  }
  if (!canAccessClass(req.session, userClass)) {
    return res.status(403).json({ success: false, message: '只能查阅本班提案' });
  }
  const proposals = readJSONFile('proposals.json').filter(
    (p) => (p.className || '').toUpperCase() === userClass
  );
  res.json(proposals);
});

// 更新提案状态（待处理 / 处理中 / 已解决）
app.put('/api/proposals/:id/status', requireAuth('teacher', 'super'), (req, res) => {
  const proposalId = parseInt(req.params.id);
  const status = (req.body || {}).status;
  let proposals = readJSONFile('proposals.json');

  const target = proposals.find((p) => p.id === proposalId);
  if (!target) return res.status(404).json({ success: false, message: '未找到该工单' });
  if (!canAccessClass(req.session, target.className)) {
    return res.status(403).json({ success: false, message: '无权处理其他班级的工单' });
  }

  proposals = proposals.map((p) => (p.id === proposalId ? { ...p, status } : p));
  writeJSONFile('proposals.json', proposals);
  res.json({ success: true });
});

// 提交 / 更新提案答复（学生端可见）
app.put('/api/proposals/:id/feedback', requireAuth('teacher', 'super'), (req, res) => {
  const proposalId = parseInt(req.params.id);
  const body = req.body || {};
  let proposals = readJSONFile('proposals.json');

  const target = proposals.find((p) => p.id === proposalId);
  if (!target) return res.status(404).json({ success: false, message: '未找到该工单' });
  if (!canAccessClass(req.session, target.className)) {
    return res.status(403).json({ success: false, message: '无权处理其他班级的工单' });
  }

  proposals = proposals.map((p) => {
    if (p.id !== proposalId) return p;
    return {
      ...p,
      feedback: typeof body.feedback === 'string' ? body.feedback.slice(0, 1500) : (p.feedback || ''),
      status: body.status || p.status || '待处理'
    };
  });
  writeJSONFile('proposals.json', proposals);
  res.json({ success: true });
});

// 删除工单
app.delete('/api/proposals/:id', requireAuth('teacher', 'super'), (req, res) => {
  const proposalId = parseInt(req.params.id);
  let proposals = readJSONFile('proposals.json');

  const target = proposals.find((p) => p.id === proposalId);
  if (!target) return res.status(404).json({ success: false, message: '未找到该工单' });
  if (!canAccessClass(req.session, target.className)) {
    return res.status(403).json({ success: false, message: '无权删除其他班级的工单' });
  }

  proposals = proposals.filter((p) => p.id !== proposalId);
  writeJSONFile('proposals.json', proposals);
  res.json({ success: true });
});

// ==================== 2. 秘密基地社区接口（帖子 / 点赞 / 回复 / 审核） ====================

// 获取公开动态（历史数据没有 status 字段，视为已通过）
app.get(['/api/posts', '/api/community'], (req, res) => {
  const posts = readPosts().filter(
    (p) => !p.status || p.status === 'approved'
  );
  res.json(posts);
});

// 发布动态（进入审核队列，审核通过后才在社区公开展示）
app.post(['/api/posts', '/api/community'], (req, res) => {
  const posts = readPosts();
  const body = req.body || {};
  const newPost = {
    id: Date.now(),
    title: String(body.title || '无标题').slice(0, 120),
    category: body.category || '🎉 基地交流',
    content: String(body.content || '').slice(0, 2000),
    author: String(body.author || '匿名同学').slice(0, 40),
    likes: 0,
    comments: [],
    status: 'pending',
    date: nowString(),
    createdAt: nowString()
  };
  posts.unshift(newPost);
  writePosts(posts);
  res.json({ success: true, message: '已提交，等待管理员审核后公开展示', post: newPost });
});

// 点赞
app.post(['/api/posts/like', '/api/community/:id/like'], (req, res) => {
  const body = req.body || {};
  const id = Number(req.params && req.params.id ? req.params.id : body.id);
  let posts = readPosts();
  let found = false;
  posts = posts.map((p) => {
    if (p.id === id) {
      found = true;
      return { ...p, likes: (p.likes || 0) + 1 };
    }
    return p;
  });
  if (!found) return res.status(404).json({ success: false, message: '动态不存在' });
  writePosts(posts);
  res.json({ success: true });
});

// 回复
app.post('/api/posts/comment', (req, res) => {
  const body = req.body || {};
  if (!body.content) return res.status(400).json({ success: false, message: '回复内容不能为空' });
  const postId = Number(body.postId);
  let posts = readPosts();
  let found = false;
  posts = posts.map((p) => {
    if (p.id === postId) {
      found = true;
      return {
        ...p,
        comments: [...(p.comments || []), {
          author: String(body.author || '热心同学').slice(0, 40),
          content: String(body.content).slice(0, 800),
          date: nowString()
        }]
      };
    }
    return p;
  });
  if (!found) return res.status(404).json({ success: false, message: '动态不存在' });
  writePosts(posts);
  res.json({ success: true });
});

// 管理端：查看全部动态（含待审核 / 已拒绝）
app.get('/api/admin/posts', requireAuth('super'), (req, res) => {
  res.json(readJSONFile('posts.json'));
});

// 管理端：审核通过 / 拒绝（兼容 peter-admin.html 的 /approve 与 /reject 两种写法）
const auditPost = (status) => (req, res) => {
  const id = Number(req.params.id);
  let posts = readPosts();
  const target = posts.find((p) => p.id === id);
  if (!target) return res.status(404).json({ success: false, message: '动态不存在' });
  posts = posts.map((p) => (p.id === id ? { ...p, status } : p));
  writePosts(posts);
  res.json({ success: true });
};

app.post('/api/admin/posts/:id/approve', requireAuth('super'), auditPost('approved'));
app.post('/api/admin/posts/:id/reject', requireAuth('super'), auditPost('rejected'));

app.post('/api/admin/posts/audit', requireAuth('super'), (req, res) => {
  const body = req.body || {};
  if (!['approved', 'rejected'].includes(body.status)) {
    return res.status(400).json({ success: false, message: '非法的审核状态' });
  }
  const id = Number(body.id);
  let posts = readPosts();
  const target = posts.find((p) => p.id === id);
  if (!target) return res.status(404).json({ success: false, message: '动态不存在' });

  posts = posts.map((p) => (p.id === id ? { ...p, status: body.status } : p));
  writePosts(posts);
  res.json({ success: true });
});

// 管理端：删除动态
app.delete('/api/admin/posts/:id', requireAuth('super'), (req, res) => {
  const id = Number(req.params.id);
  let posts = readPosts();
  const initialLength = posts.length;
  posts = posts.filter((p) => p.id !== id);
  if (posts.length < initialLength) {
    writePosts(posts);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '动态不存在' });
  }
});

// ==================== 3. 新闻发布与阅读接口 ====================

// 获取新闻列表（首页活动栏与新闻网页共用，公开可读）
app.get('/api/news', (req, res) => {
  const news = readJSONFile('news.json').filter(
    (n) => !n.status || n.status === 'approved'
  );
  res.json(news);
});

// 只接受 YYYY-MM-DD，其它一律当空
function normalizeDate(value) {
  const v = String(value || '').trim();
  const m = v.match(/^(\d{4}-\d{2}-\d{2})/);
  if (!m) return '';
  const d = new Date(`${m[1]}T00:00:00`);
  return Number.isNaN(d.getTime()) ? '' : m[1];
}

// 首页活动日历：新闻 + 已通过的社团动态，合并成一份活动清单
app.get('/api/events', (req, res) => {
  const clubs = readJSONFile('clubs.json');
  const clubMap = new Map(clubs.map((c) => [c.id, c]));
  const events = [];

  readJSONFile('news.json')
    .filter((n) => !n.status || n.status === 'approved')
    .forEach((n) => {
      const date = normalizeDate(n.eventDate) || normalizeDate(n.date);
      if (!date) return;
      events.push({
        id: String(n.id),
        source: 'news',
        category: n.category || 'News (官方快讯)',
        title: n.title || '未命名活动',
        summary: String(n.content || '').replace(/<[^>]+>/g, '').slice(0, 90),
        date,
        time: n.eventTime || '',
        eventDate: normalizeDate(n.eventDate),
        url: `/news.html?id=${encodeURIComponent(n.id)}`
      });
    });

  readJSONFile('clubArticles.json')
    .filter((a) => a.status === 'approved')
    .forEach((a) => {
      const date = normalizeDate(a.eventDate) || normalizeDate(a.date);
      if (!date) return;
      const club = clubMap.get(a.clubId) || {};
      events.push({
        id: String(a.id),
        source: 'club',
        category: '社团活动',
        title: a.title || '社团动态',
        summary: String(a.content || '').replace(/<[^>]+>/g, '').slice(0, 90),
        date,
        time: a.eventTime || '',
        eventDate: normalizeDate(a.eventDate),
        clubId: a.clubId,
        clubName: club.nameZh || club.nameEn || a.clubId || '',
        emoji: club.emoji || '🎯',
        url: `/club-article.html?id=${encodeURIComponent(a.id)}`
      });
    });

  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  res.json({ events, today: nowString().slice(0, 10) });
});

// 发布新闻（需宣传部或总管理员登录；multipart：标题 / 分类 / 正文 / 署名 / 封面图）
app.post('/api/news', requireAuth('media', 'super'), (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message || '图片上传失败' });
    }
    const body = req.body || {};
    if (!body.title || !body.content) {
      return res.status(400).json({ success: false, message: '标题与正文为必填项' });
    }
    const news = readJSONFile('news.json');
    const newItem = {
      id: Date.now(),
      title: String(body.title).slice(0, 120),
      category: body.category || 'News (官方快讯)',
      content: String(body.content).slice(0, 5000),
      author: body.author || '宣传部 (Media & Press Dept)',
      image: req.file ? `/uploads/${req.file.filename}` : '',
      status: 'approved',
      date: nowString().slice(0, 10),
      eventDate: normalizeDate(body.eventDate),
      eventTime: String(body.eventTime || '').slice(0, 20)
    };
    news.unshift(newItem);
    writeJSONFile('news.json', news);
    res.json({ success: true, news: newItem });
  });
});

// 删除新闻
app.delete(['/api/news/:id', '/api/admin/news/:id'], requireAuth('media', 'super'), (req, res) => {
  const id = Number(req.params.id);
  const news = readJSONFile('news.json');
  const target = news.find((n) => n.id === id);
  const remaining = news.filter((n) => n.id !== id);
  if (remaining.length < news.length) {
    // 顺手清理本地上传的封面文件（仅限 /uploads 目录，避免误删站点图片）
    if (target && target.image && target.image.startsWith('/uploads/')) {
      const filePath = path.join(__dirname, 'public', target.image);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    }
    writeJSONFile('news.json', remaining);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '未找到该文章' });
  }
});

// 启动服务器

// ==================== 4. 社团信息接口 ====================

// 公开：全部社团
app.get('/api/clubs', (req, res) => {
  res.json(readJSONFile('clubs.json'));
});

// 公开：单个社团（详情页）
app.get('/api/clubs/:id', (req, res) => {
  const club = readJSONFile('clubs.json').find((c) => c.id === req.params.id);
  if (!club) return res.status(404).json({ success: false, message: '未找到该社团' });
  res.json(club);
});

// 仅总管理员：修改社团信息（名称 / emoji / 分类 / 简介 / 目标 / 活动通知等）
app.put('/api/clubs/:id', requireAuth('super'), (req, res) => {
  const body = req.body || {};
  let clubs = readJSONFile('clubs.json');
  const target = clubs.find((c) => c.id === req.params.id);
  if (!target) return res.status(404).json({ success: false, message: '未找到该社团' });

  const editable = ['nameZh', 'nameEn', 'emoji', 'section', 'badgeEn', 'badgeColor',
    'categoryEn', 'site', 'advisor', 'meeting', 'introZh', 'introEn', 'goals', 'events', 'headPassword'];
  const updated = { ...target };
  editable.forEach((key) => {
    if (typeof body[key] === 'string') updated[key] = body[key].slice(0, 3000);
  });

  clubs = clubs.map((c) => (c.id === target.id ? updated : c));
  writeJSONFile('clubs.json', clubs);
  res.json({ success: true, club: updated });
});

// 仅总管理员：新增社团
app.post('/api/clubs', requireAuth('super'), (req, res) => {
  const body = req.body || {};
  const clubs = readJSONFile('clubs.json');
  const id = String(body.id || '').trim();
  if (!id) return res.status(400).json({ success: false, message: '缺少社团 id' });
  if (clubs.some((c) => c.id === id)) return res.status(409).json({ success: false, message: '该 id 已存在' });

  const club = {
    id,
    section: body.section || 'student',
    emoji: body.emoji || '🏫',
    nameZh: body.nameZh || '新社团',
    nameEn: body.nameEn || '',
    badgeEn: body.badgeEn || 'NEW CLUB',
    badgeColor: body.badgeColor || 'badge-green',
    categoryEn: body.categoryEn || 'Club',
    site: body.site || 'Campus',
    advisor: body.advisor || '',
    meeting: body.meeting || '',
    introZh: body.introZh || '',
    introEn: body.introEn || '',
    goals: body.goals || '',
    events: body.events || '',
    headPassword: body.headPassword || CLUB_DEFAULT_PASSWORD
  };
  clubs.push(club);
  writeJSONFile('clubs.json', clubs);
  res.json({ success: true, club });
});

// 仅总管理员：删除社团
app.delete('/api/clubs/:id', requireAuth('super'), (req, res) => {
  const clubs = readJSONFile('clubs.json');
  if (!clubs.some((c) => c.id === req.params.id)) {
    return res.status(404).json({ success: false, message: '未找到该社团' });
  }
  writeJSONFile('clubs.json', clubs.filter((c) => c.id !== req.params.id));
  // 一并清掉该社团的动态文章，避免详情页出现孤儿数据
  const articles = readJSONFile('clubArticles.json');
  writeJSONFile('clubArticles.json', articles.filter((a) => a.clubId !== req.params.id));
  res.json({ success: true });
});


// 社团负责人：上传动态配图 / 短视频，返回可引用的地址
app.post('/api/club/upload', requireAuth('club'), (req, res) => {
  clubUpload.array('media', 4)(req, res, (err) => {
    if (err) {
      const msg = err.code === 'LIMIT_FILE_SIZE' ? '视频不能超过 20MB，图片不能超过 2MB' : (err.message || '上传失败');
      return res.status(400).json({ success: false, message: msg });
    }
    const all = req.files || [];
    // 图片单独卡 2MB：超了立刻删盘，不留在服务器上
    const tooBig = all.filter((f) => /^image\//.test(f.mimetype) && f.size > IMAGE_LIMIT);
    if (tooBig.length) {
      all.forEach((f) => { try { fs.unlinkSync(f.path); } catch (e) { /* ignore */ } });
      return res.status(400).json({ success: false, message: `图片不能超过 2MB（${tooBig[0].originalname} 太大了），请压缩后再上传` });
    }
    const files = all.map((f) => ({
      url: `/uploads/${f.filename}`,
      type: /^video\//.test(f.mimetype) ? 'video' : 'image',
      name: f.originalname
    }));
    if (!files.length) return res.status(400).json({ success: false, message: '没有收到文件' });
    res.json({ success: true, files });
  });
});

// 校验前端传回的媒体列表，只接受本站 /uploads 下的相对地址
function normalizeMedia(input) {
  let list = input;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch (e) { list = []; }
  }
  if (!Array.isArray(list)) return [];
  return list
    .filter((m) => m && typeof m.url === 'string' && /^\/uploads\/[\w.-]+$/.test(m.url))
    .slice(0, 4)
    .map((m) => ({ url: m.url, type: m.type === 'video' ? 'video' : 'image' }));
}

// ==================== 5. 社团动态（文章）接口 ====================

// 公开：某个社团已审核通过的文章
app.get('/api/clubs/:id/articles', (req, res) => {
  const list = readJSONFile('clubArticles.json')
    .filter((a) => a.clubId === req.params.id && a.status === 'approved')
    .sort((a, b) => b.id - a.id);
  res.json(list);
});

// 公开：单篇文章详情（仅已通过）
app.get('/api/club-articles/:id', (req, res) => {
  const article = readJSONFile('clubArticles.json').find((a) => String(a.id) === String(req.params.id));
  if (!article || article.status !== 'approved') {
    return res.status(404).json({ success: false, message: '文章不存在或尚未通过审核' });
  }
  res.json(article);
});

// 社团负责人：查看本社团全部文章（含待审核 / 被拒）
app.get('/api/club/articles', requireAuth('club'), (req, res) => {
  const list = readJSONFile('clubArticles.json')
    .filter((a) => a.clubId === req.session.clubId)
    .sort((a, b) => b.id - a.id);
  res.json(list);
});

// 社团负责人：发布新动态（进入待审核）
app.post('/api/club/articles', requireAuth('club'), (req, res) => {
  const body = req.body || {};
  const title = String(body.title || '').trim();
  const content = sanitizeRich(body.content || '');
  if (!title || !content) {
    return res.status(400).json({ success: false, message: '标题和正文都不能为空' });
  }
  const articles = readJSONFile('clubArticles.json');
  const article = {
    id: Date.now(),
    clubId: req.session.clubId,
    title: title.slice(0, 120),
    content: content.slice(0, 8000),
    media: normalizeMedia(body.media),
    author: String(body.author || '社团负责人').slice(0, 40),
    status: 'pending',
    feedback: '',
    date: nowString(),
    eventDate: normalizeDate(body.eventDate),
    eventTime: String(body.eventTime || '').slice(0, 20)
  };
  articles.unshift(article);
  writeJSONFile('clubArticles.json', articles);
  res.json({ success: true, article });
});

// 社团负责人：修改自己的文章（仅待审核或被拒可改）
app.put('/api/club/articles/:id', requireAuth('club'), (req, res) => {
  const id = String(req.params.id);
  const body = req.body || {};
  const articles = readJSONFile('clubArticles.json');
  const target = articles.find((a) => String(a.id) === id);
  if (!target) return res.status(404).json({ success: false, message: '文章不存在' });
  if (target.clubId !== req.session.clubId) {
    return res.status(403).json({ success: false, message: '只能修改本社团的文章' });
  }
  if (target.status === 'approved') {
    return res.status(400).json({ success: false, message: '已发布的文章不能直接修改，请联系管理员下架后重发' });
  }
  const updated = {
    ...target,
    title: typeof body.title === 'string' && body.title.trim() ? body.title.slice(0, 120) : target.title,
    content: typeof body.content === 'string' && body.content.trim()
      ? sanitizeRich(body.content).slice(0, 8000)
      : target.content,
    media: body.media !== undefined ? normalizeMedia(body.media) : target.media || [],
    status: 'pending',
    feedback: '',
    date: nowString()
  };
  writeJSONFile('clubArticles.json', articles.map((a) => (String(a.id) === id ? updated : a)));
  res.json({ success: true, article: updated });
});

// 社团负责人：删除自己的文章
app.delete('/api/club/articles/:id', requireAuth('club'), (req, res) => {
  const id = String(req.params.id);
  const articles = readJSONFile('clubArticles.json');
  const target = articles.find((a) => String(a.id) === id);
  if (!target) return res.status(404).json({ success: false, message: '文章不存在' });
  if (target.clubId !== req.session.clubId) {
    return res.status(403).json({ success: false, message: '只能删除本社团的文章' });
  }
  writeJSONFile('clubArticles.json', articles.filter((a) => String(a.id) !== id));
  res.json({ success: true });
});

// 总管理员：全部社团文章（默认全部，可 ?status=pending 过滤）
app.get('/api/admin/club-articles', requireAuth('super'), (req, res) => {
  let list = readJSONFile('clubArticles.json');
  const status = req.query.status;
  if (status) list = list.filter((a) => a.status === status);
  res.json(list.sort((a, b) => b.id - a.id));
});

// 总管理员：审核通过 / 拒绝
const auditClubArticle = (status) => (req, res) => {
  const id = String(req.params.id);
  const articles = readJSONFile('clubArticles.json');
  if (!articles.some((a) => String(a.id) === id)) {
    return res.status(404).json({ success: false, message: '文章不存在' });
  }
  const feedback = String((req.body || {}).feedback || '');
  writeJSONFile('clubArticles.json', articles.map((a) => (
    String(a.id) === id ? { ...a, status, feedback: feedback.slice(0, 500) } : a
  )));
  res.json({ success: true });
};
app.post('/api/admin/club-articles/:id/approve', requireAuth('super'), auditClubArticle('approved'));
app.post('/api/admin/club-articles/:id/reject', requireAuth('super'), auditClubArticle('rejected'));

// 总管理员：删除文章
app.delete('/api/admin/club-articles/:id', requireAuth('super'), (req, res) => {
  const id = String(req.params.id);
  const articles = readJSONFile('clubArticles.json');
  writeJSONFile('clubArticles.json', articles.filter((a) => String(a.id) !== id));
  res.json({ success: true });
});


// ==================== 6. 无 .html 后缀的友好地址 ====================
// 让 /news-admin、/club-admin 这类地址也能直接打开，避免手输漏掉 .html 变成 404
const PAGE_ALIASES = {
  index: 'index.html',
  home: 'index.html',
  clubs: 'clubs.html',
  news: 'news.html',
  'news-admin': 'news-admin.html',
  'news.admin': 'news-admin.html',
  'club.admin': 'club-admin.html',
  'peter.admin': 'peter-admin.html',
  'publish-news': 'publish-news.html',
  community: 'community.html',
  feedback: 'feedback.html',
  'student-council': 'student-council.html',
  'student-view': 'student-view.html',
  admin: 'admin.html',
  'peter-admin': 'peter-admin.html',
  'club-admin': 'club-admin.html',
  'club-detail': 'club-detail.html',
  'club-article': 'club-article.html'
};

Object.keys(PAGE_ALIASES).forEach((alias) => {
  app.get(`/${alias}`, (req, res) => {
    // 带上原有查询串，方便 /club-detail?id=mun 这类深链
    const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
    res.redirect(301, `/${PAGE_ALIASES[alias]}${qs}`);
  });
});


// 首页数据卡：公开统计（不含任何个人信息）
// 上传目录体积（递归统计，用于容量监控）
function uploadsUsage() {
  let bytes = 0;
  let files = 0;
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walk(full);
      try { bytes += fs.statSync(full).size; files += 1; } catch (e) { /* ignore */ }
    });
  };
  walk(uploadDir);
  return { bytes, files };
}

const UPLOAD_SOFT_LIMIT = 2 * 1024 * 1024 * 1024; // 2GB 告警线
const TRASH_DIR = path.join(uploadDir, '_trash');
const TRASH_KEEP_DAYS = 30;

// 回收站结构：_trash/YYYY-MM-DD/文件 —— 按「放进回收站的日期」计算保留期，
// 不用文件自身 mtime（移动不会改变旧文件的修改时间，否则会被立刻误删）
function purgeUploadTrash() {
  const now = Date.now();
  let removed = 0;
  const dropDir = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    entries.forEach((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return dropDir(full);
      try { fs.unlinkSync(full); removed += 1; } catch (e) { /* ignore */ }
    });
  };

  let entries = [];
  try { entries = fs.readdirSync(TRASH_DIR, { withFileTypes: true }); } catch (e) { return; }

  entries.forEach((entry) => {
    const full = path.join(TRASH_DIR, entry.name);
    if (entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name)) {
      const stamp = new Date(`${entry.name}T00:00:00`).getTime();
      if (Number.isFinite(stamp) && now - stamp > TRASH_KEEP_DAYS * 24 * 3600 * 1000) {
        dropDir(full);
        try { fs.rmdirSync(full); } catch (e) { /* ignore */ }
      }
      return;
    }
    if (entry.isFile()) {
      // 零散的旧文件：按最后修改时间兜底
      try {
        const stat = fs.statSync(full);
        if (now - stat.mtimeMs > TRASH_KEEP_DAYS * 24 * 3600 * 1000) { fs.unlinkSync(full); removed += 1; }
      } catch (e) { /* ignore */ }
    }
  });

  if (removed) console.log(`[存储] 已清理回收站中 ${removed} 个超过 ${TRASH_KEEP_DAYS} 天的文件`);
}

setTimeout(purgeUploadTrash, 30 * 1000);
setInterval(purgeUploadTrash, 24 * 3600 * 1000);

async function checkUploadsCapacity() {
  const { bytes, files } = uploadsUsage();
  const mb = (bytes / 1024 / 1024).toFixed(1);
  if (bytes <= UPLOAD_SOFT_LIMIT) return;
  const text = `[存储告警] 社团/新闻附件已占用 ${mb} MB（${files} 个文件），超过 2GB 阈值。建议检查视频附件或接入对象存储。`;
  console.warn(text);
  const hook = process.env.FEISHU_WEBHOOK;
  if (hook && typeof fetch === 'function') {
    try {
      await fetch(hook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ msg_type: 'text', content: { text: `${text}\nhttp://162.14.120.191:8090/peter-admin.html` } })
      });
    } catch (e) { /* 告警失败不影响主服务 */ }
  }
}

setTimeout(checkUploadsCapacity, 60 * 1000);
setInterval(checkUploadsCapacity, 6 * 60 * 60 * 1000);

app.get('/api/stats', (req, res) => {
  const clubs = readJSONFile('clubs.json');
  const news = readJSONFile('news.json');
  const articles = readJSONFile('clubArticles.json').filter((a) => a.status === 'approved');
  const proposals = readJSONFile('proposals.json');
  const answered = proposals.filter((p) => p.feedback && String(p.feedback).trim()).length;
  res.json({
    clubs: clubs.length,
    clubSections: new Set(clubs.map((c) => c.section).filter(Boolean)).size,
    news: news.length,
    clubArticles: articles.length,
    proposals: proposals.length,
    answered,
    answeredRate: proposals.length ? Math.round((answered / proposals.length) * 100) : null,
    uploads: (() => {
      const u = uploadsUsage();
      return { mb: +(u.bytes / 1024 / 1024).toFixed(1), files: u.files, limitMb: 2048 };
    })()
  });
});

app.listen(PORT, () => {
  console.log(`\n============================================================`);
  console.log(`🚀 HPA 学生会系统已完美运行: http://localhost:${PORT}`);
  console.log(`============================================================`);
  console.log(`📌 核心网战与后台地址清单:`);
  console.log(`  > 🏠 首页大厅:             http://localhost:${PORT}/`);
  console.log(`  > 💬 交流空间:             http://localhost:${PORT}/community.html`);
  console.log(`  > 🐻 Peter专属控制台后台:   http://localhost:${PORT}/peter-admin.html`);
  console.log(`  > 🏛️ 学生会架构:           http://localhost:${PORT}/student-council.html`);
  console.log(`  > 📰 全校新闻网:           http://localhost:${PORT}/news.html`);
  console.log(`  > 🎯 社团天地:             http://localhost:${PORT}/clubs.html`);
  console.log(`  > 💡 声音与提案:           http://localhost:${PORT}/feedback.html`);
  console.log(`  > 🔒 班主任工单后台:       http://localhost:${PORT}/admin.html`);
  console.log(`  > 📢 宣传部发布后台:       http://localhost:${PORT}/news-admin.html`);
  console.log(`  > 🏫 社团负责人后台:       http://localhost:${PORT}/club-admin.html`);
  console.log(`============================================================\n`);
});
