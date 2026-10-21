const express = require('express');
const fs = require('fs');
const path = require('path');
const app = express();
const PORT = 8090;

// 中间件配置
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'views')));
app.use(express.static(path.join(__dirname, 'public')));

// 辅助函数：通用 JSON 文件读写工具
const readJSONFile = (filename) => {
  const filePath = path.join(__dirname, filename);
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, JSON.stringify([]));
  }
  try {
    const data = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(data);
  } catch (err) {
    return [];
  }
};

const writeJSONFile = (filename, data) => {
  const filePath = path.join(__dirname, filename);
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
};

// ==================== 1. 学生提案与工单系统接口 ====================

// 获取所有提案列表
app.get('/api/proposals', (req, res) => {
  const proposals = readJSONFile('proposals.json');
  res.json(proposals);
});

// 提交新提案
app.post('/api/proposals', (req, res) => {
  const proposals = readJSONFile('proposals.json');
  const newProposal = {
    id: Date.now(),
    className: req.body.className || '未指定班级',
    category: req.body.category || '校园建议',
    title: req.body.title || '无标题',
    content: req.body.content || '',
    author: req.body.author || '匿名同学',
    status: '待处理',
    date: new Date().toLocaleString()
  };
  proposals.unshift(newProposal);
  writeJSONFile('proposals.json', proposals);
  res.json({ success: true, proposal: newProposal });
});

// 更新提案状态（阶段更新：待处理 / 处理中 / 已解决）
app.put('/api/proposals/:id/status', (req, res) => {
  const proposalId = parseInt(req.params.id);
  const { status } = req.body;
  let proposals = readJSONFile('proposals.json');
  
  let found = false;
  proposals = proposals.map(p => {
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

// 删除工单功能
app.delete('/api/proposals/:id', (req, res) => {
  const proposalId = parseInt(req.params.id);
  let proposals = readJSONFile('proposals.json');
  
  const initialLength = proposals.length;
  proposals = proposals.filter(p => p.id !== proposalId);

  if (proposals.length < initialLength) {
    writeJSONFile('proposals.json', proposals);
    res.json({ success: true });
  } else {
    res.status(404).json({ success: false, message: '未找到该工单' });
  }
});

// ==================== 2. 文章发布与社团数据接口 ====================

// 获取文章/新闻列表
app.get('/api/posts', (req, res) => {
  const posts = readJSONFile('posts.json');
  res.json(posts);
});

// 发布新文章
app.post('/api/posts', (req, res) => {
  const posts = readJSONFile('posts.json');
  const newPost = {
    id: Date.now(),
    title: req.body.title || '无标题',
    category: req.body.category || '校园动态',
    content: req.body.content || '',
    author: req.body.author || '学生会宣传部',
    date: new Date().toLocaleDateString()
  };
  posts.unshift(newPost);
  writeJSONFile('posts.json', posts);
  res.json({ success: true, post: newPost });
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
  console.log(`  > 🔒 班主任工单后台:       http://localhost:${PORT}/admin.html`);
  console.log(`  > 📢 宣传部发布后台:       http://localhost:${PORT}/publish-news.html`);
  console.log(`============================================================\n`);
});