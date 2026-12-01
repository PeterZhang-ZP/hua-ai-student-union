const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const app = express();
const PORT = process.env.PORT || 8090;

// 中间件配置
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'views')));
app.use(express.static(path.join(__dirname, 'public')));

// 数据文件统一放在 data 目录，避免和静态资源混在一起；首次启动自动从根目录迁移旧数据
const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

['proposals.json', 'posts.json', 'news.json'].forEach((name) => {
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
    return [];
  }
};

const writeJSONFile = (filename, data) => {
  const filePath = path.join(DATA_DIR, filename);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
};

const nowString = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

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

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!/^image\//.test(file.mimetype)) {
      return cb(new Error('只允许上传图片文件'));
    }
    cb(null, true);
  }
});

// ==================== 1. 学生提案与工单系统接口 ====================

// 获取提案列表（支持 ?className= 过滤，供后台按班级取数）
app.get('/api/proposals', (req, res) => {
  let proposals = readJSONFile('proposals.json');
  const className = req.query.className;
  if (className && className !== 'ALL') {
    proposals = proposals.filter((p) => (p.className || '').toUpperCase() === className.toUpperCase());
  }
  res.json(proposals);
});

// 提交新提案（同时兼容前端 description / contact / anonymous 与旧版 content / author）
app.post('/api/proposals', (req, res) => {
  const proposals = readJSONFile('proposals.json');
  const body = req.body || {};
  const anonymous = body.anonymous === true || body.anonymous === 'true';
  const newProposal = {
    id: Date.now(),
    className: body.className || '未指定班级',
    category: body.category || '校园建议',
    title: body.title || '无标题',
    content: body.content || body.description || '',
    contact: anonymous ? '' : (body.contact || ''),
    author: anonymous ? '匿名同学' : (body.author || '实名同学'),
    anonymous,
    feedback: '',
    status: '待处理',
    date: nowString()
  };
  proposals.unshift(newProposal);
  writeJSONFile('proposals.json', proposals);
  res.json({ success: true, proposal: newProposal });
});

// 按班级查询提案（student-view.html 使用，只返回本班数据）
app.post('/api/admin/proposals', (req, res) => {
  const userClass = (req.body || {}).userClass;
  if (!userClass) {
    return res.status(400).json({ success: false, message: '缺少班级参数' });
  }
  const proposals = readJSONFile('proposals.json').filter(
    (p) => (p.className || '').toUpperCase() === String(userClass).toUpperCase()
  );
  res.json(proposals);
});

// 更新提案状态（阶段更新：待处理 / 处理中 / 已解决）
app.put('/api/proposals/:id/status', (req, res) => {
  const proposalId = parseInt(req.params.id);
  const status = (req.body || {}).status;
  let proposals = readJSONFile('proposals.json');

  let found = false;
  proposals = proposals.map((p) => {
    if (p.id === proposalId) {
      found = true;
      return { ...p, status: status };
    }
    return p;
  });

  if (found) {
    writeJSONFile('proposals.json', proposals);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '未找到该工单' });
  }
});

// 提交 / 更新提案答复（班主任或学生会回填，学生端可见）
app.put('/api/proposals/:id/feedback', (req, res) => {
  const proposalId = parseInt(req.params.id);
  const body = req.body || {};
  let proposals = readJSONFile('proposals.json');

  let found = false;
  proposals = proposals.map((p) => {
    if (p.id === proposalId) {
      found = true;
      return {
        ...p,
        feedback: typeof body.feedback === 'string' ? body.feedback : (p.feedback || ''),
        status: body.status || p.status || '待处理'
      };
    }
    return p;
  });

  if (found) {
    writeJSONFile('proposals.json', proposals);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '未找到该工单' });
  }
});

// 删除工单功能
app.delete('/api/proposals/:id', (req, res) => {
  const proposalId = parseInt(req.params.id);
  let proposals = readJSONFile('proposals.json');

  const initialLength = proposals.length;
  proposals = proposals.filter((p) => p.id !== proposalId);

  if (proposals.length < initialLength) {
    writeJSONFile('proposals.json', proposals);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '未找到该工单' });
  }
});

// ==================== 2. 秘密基地社区接口（帖子 / 点赞 / 回复 / 审核） ====================

// 获取公开动态（历史数据没有 status 字段，视为已通过，避免老帖消失）
app.get('/api/posts', (req, res) => {
  const posts = readJSONFile('posts.json').filter(
    (p) => !p.status || p.status === 'approved'
  );
  res.json(posts);
});

// 发布动态（进入审核队列，审核通过后才在社区公开展示）
app.post('/api/posts', (req, res) => {
  const posts = readJSONFile('posts.json');
  const body = req.body || {};
  const newPost = {
    id: Date.now(),
    title: body.title || '无标题',
    category: body.category || '🎉 基地交流',
    content: body.content || '',
    author: body.author || '匿名同学',
    likes: 0,
    comments: [],
    status: 'pending',
    date: nowString()
  };
  posts.unshift(newPost);
  writeJSONFile('posts.json', posts);
  res.json({ success: true, message: '已提交，等待管理员审核后公开展示', post: newPost });
});

// 点赞
app.post('/api/posts/like', (req, res) => {
  const id = Number((req.body || {}).id);
  let posts = readJSONFile('posts.json');
  let found = false;
  posts = posts.map((p) => {
    if (p.id === id) {
      found = true;
      return { ...p, likes: (p.likes || 0) + 1 };
    }
    return p;
  });
  if (!found) return res.status(404).json({ success: false, message: '动态不存在' });
  writeJSONFile('posts.json', posts);
  res.json({ success: true });
});

// 回复
app.post('/api/posts/comment', (req, res) => {
  const body = req.body || {};
  if (!body.content) return res.status(400).json({ success: false, message: '回复内容不能为空' });
  const postId = Number(body.postId);
  let posts = readJSONFile('posts.json');
  let found = false;
  posts = posts.map((p) => {
    if (p.id === postId) {
      found = true;
      return {
        ...p,
        comments: [...(p.comments || []), { author: body.author || '热心同学', content: body.content, date: nowString() }]
      };
    }
    return p;
  });
  if (!found) return res.status(404).json({ success: false, message: '动态不存在' });
  writeJSONFile('posts.json', posts);
  res.json({ success: true });
});

// 管理端：查看全部动态（含待审核 / 已拒绝）
app.get('/api/admin/posts', (req, res) => {
  res.json(readJSONFile('posts.json'));
});

// 管理端：审核通过 / 拒绝
app.post('/api/admin/posts/audit', (req, res) => {
  const body = req.body || {};
  if (!['approved', 'rejected'].includes(body.status)) {
    return res.status(400).json({ success: false, message: '非法的审核状态' });
  }
  const id = Number(body.id);
  let posts = readJSONFile('posts.json');
  let found = false;
  posts = posts.map((p) => {
    if (p.id === id) {
      found = true;
      return { ...p, status: body.status };
    }
    return p;
  });
  if (!found) return res.status(404).json({ success: false, message: '动态不存在' });
  writeJSONFile('posts.json', posts);
  res.json({ success: true });
});

// 管理端：删除动态
app.delete('/api/admin/posts/:id', (req, res) => {
  const id = Number(req.params.id);
  let posts = readJSONFile('posts.json');
  const initialLength = posts.length;
  posts = posts.filter((p) => p.id !== id);
  if (posts.length < initialLength) {
    writeJSONFile('posts.json', posts);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '动态不存在' });
  }
});

// ==================== 3. 新闻发布与阅读接口 ====================

// 获取新闻列表（首页活动栏与新闻网页共用）
app.get('/api/news', (req, res) => {
  const news = readJSONFile('news.json').filter(
    (n) => !n.status || n.status === 'approved'
  );
  res.json(news);
});

// 发布新闻（multipart：标题 / 分类 / 正文 / 署名 / 封面图）
app.post('/api/news', (req, res) => {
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
      title: body.title,
      category: body.category || 'News (官方快讯)',
      content: body.content,
      author: body.author || '宣传部 (Media & Press Dept)',
      image: req.file ? `/uploads/${req.file.filename}` : '',
      status: 'approved',
      date: nowString().slice(0, 10)
    };
    news.unshift(newItem);
    writeJSONFile('news.json', news);
    res.json({ success: true, news: newItem });
  });
});

// 删除新闻
app.delete('/api/news/:id', (req, res) => {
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
app.listen(PORT, () => {
  console.log(`\n============================================================`);
  console.log(`🚀 HPA 学生会系统已完美运行: http://localhost:${PORT}`);
  console.log(`============================================================`);
  console.log(`📌 核心网战与后台地址清单:`);
  console.log(`  > 🏠 首页大厅:             http://localhost:${PORT}/`);
  console.log(`  > 🔥 Peter的秘密基地:       http://localhost:${PORT}/community.html`);
  console.log(`  > 🐻 Peter专属控制台后台:   http://localhost:${PORT}/peter-admin.html`);
  console.log(`  > 🏛️ 学生会架构:           http://localhost:${PORT}/student-council.html`);
  console.log(`  > 📰 全校新闻网:           http://localhost:${PORT}/news.html`);
  console.log(`  > 🎯 社团天地:             http://localhost:${PORT}/clubs.html`);
  console.log(`  > 💡 声音与提案:           http://localhost:${PORT}/feedback.html`);
  console.log(`  >  🔒 班主任工单后台:       http://localhost:${PORT}/admin.html`);
  console.log(`  > 📢 宣传部发布后台:       http://localhost:${PORT}/publish-news.html`);
  console.log(`============================================================\n`);
});
