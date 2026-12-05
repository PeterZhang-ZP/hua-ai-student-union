/* ==========================================================================
   HUAAI Preparatory Academy · 全站实时搜索（Spotlight）
   任意页面引入即可使用：⌘K / Ctrl+K 唤起，Esc 关闭，右下角也有浮动按钮。
   搜索内容实时来自后端：社团（/api/clubs）、新闻（/api/news），加上固定页面入口。
   ========================================================================== */
(function () {
  if (window.__hpaSpotlightReady) return;
  window.__hpaSpotlightReady = true;

  // ---------- 固定页面入口 ----------
  const STATIC_ENTRIES = [
    { title: '首页 · HUAAI Preparatory Academy', url: '/', category: '页面', keywords: 'home 首页 index' },
    { title: '学生会架构 (Student Council)', url: '/student-council.html', category: '页面', keywords: '架构 主席团 structure' },
    { title: '主席团 (Executive Committee)', url: '/dept-executive.html', category: '部门', keywords: '主席 副主席 executive' },
    { title: '宣传部 (Media & PR)', url: '/dept-media.html', category: '部门', keywords: '宣传 设计 media' },
    { title: '组织部 (Organization)', url: '/dept-organization.html', category: '部门', keywords: '组织 活动 organization' },
    { title: '财务部 (Finance)', url: '/dept-finance.html', category: '部门', keywords: '财务 预算 finance' },
    { title: '新闻网 (News Portal)', url: '/news.html', category: '新闻', keywords: '新闻 公告 news' },
    { title: '社团天地 (Clubs)', url: '/clubs.html', category: '社团', keywords: '社团 招新 club' },
    { title: '声音与提案 (Student Voice)', url: '/feedback.html', category: '提案', keywords: '提案 反馈 建议 voice' },
    { title: '交流空间 (Community)', url: '/community.html', category: '社区', keywords: '交流 吐槽 社区 community' },
    { title: '社团负责人后台 (Club Console)', url: '/club-admin.html', category: '后台', keywords: '社团 后台 登录 club admin' },
    { title: '新闻发布后台 (News Console)', url: '/news-admin.html', category: '后台', keywords: '新闻 发布 news admin' }
  ];

  let index = STATIC_ENTRIES.slice();
  let loaded = false;

  // ---------- 样式兜底（无 style.css 的页面也能正常显示）----------
  function injectStyles() {
    if (document.getElementById('hpaSpotlightStyle')) return;
    const style = document.createElement('style');
    style.id = 'hpaSpotlightStyle';
    style.textContent = `
      #spotlightModal{position:fixed;inset:0;display:none;background:rgba(15,23,42,.42);
        -webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);z-index:99999;
        align-items:flex-start;justify-content:center;padding:12vh 1.2rem 1.2rem;}
      #spotlightModal .spotlight-box{background:rgba(255,255,255,.96);width:100%;max-width:600px;
        border-radius:20px;border:1px solid rgba(255,255,255,.85);box-shadow:0 25px 50px rgba(0,0,0,.22);overflow:hidden;}
      #spotlightModal .spotlight-input{width:100%;padding:1.15rem 1.5rem;border:none;outline:none;
        font-size:1rem;color:#1D1D1F;background:transparent;border-bottom:1px solid #EDEDF0;box-sizing:border-box;
        font-family:inherit;}
      #hpaSearchFab{position:fixed;left:16px;bottom:16px;z-index:9998;display:flex;align-items:center;gap:.45rem;
        background:rgba(255,255,255,.94);color:#1D1D1F;border:1px solid rgba(0,0,0,.08);border-radius:999px;
        padding:.6rem 1rem;box-shadow:0 8px 24px rgba(0,0,0,.12);cursor:pointer;font-size:.82rem;font-weight:600;
        -webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);font-family:inherit;transition:transform .15s,box-shadow .15s;}
      #hpaSearchFab:hover{transform:translateY(-1px);box-shadow:0 12px 28px rgba(0,0,0,.16);}
      #hpaSearchFab kbd{background:#F1F1F4;border-radius:5px;padding:.08rem .35rem;font-size:.72rem;color:#6B7280;font-family:inherit;}
      @media (max-width:520px){#hpaSearchFab kbd{display:none;}}
    `;
    document.head.appendChild(style);
  }

  // ---------- DOM ----------
  function ensureModal() {
    let modal = document.getElementById('spotlightModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'spotlightModal';
      modal.className = 'spotlight-modal';
      modal.innerHTML = `
        <div class="spotlight-box">
          <input type="text" id="spotlightInput" class="spotlight-input" autocomplete="off"
                 placeholder="🔍 搜索社团、新闻、部门、提案…（⌘K 唤起 / Esc 退出）">
          <div id="searchResultsList" style="padding:1.2rem 1.5rem;">
            <p style="color:#86868B;font-size:.88rem;">输入关键词开始搜索…</p>
          </div>
        </div>`;
      document.body.appendChild(modal);
    }
    // 事件绑定只做一次
    if (!modal.dataset.bound) {
      modal.dataset.bound = '1';
      modal.addEventListener('click', (e) => { if (e.target === modal) closeSpotlight(); });
      const input = modal.querySelector('#spotlightInput');
      if (input) input.addEventListener('input', (e) => handleSearch(e.target.value));
    }
    return modal;
  }

  // ---------- 索引 ----------
  async function buildIndex() {
    if (loaded) return;
    loaded = true;
    const extra = [];

    try {
      const res = await fetch('/api/clubs');
      if (res.ok) {
        const clubs = await res.json();
        // 顶栏动态岛里的社团数量跟着实时数据走
        const liveZh = document.getElementById('clubCountLive');
        const liveEn = document.getElementById('clubCountLiveEn');
        if (liveZh) liveZh.textContent = `HPA 实时: ${clubs.length} 个社团已就绪 · 按 ⌘K 搜索`;
        if (liveEn) liveEn.textContent = `HPA Live: ${clubs.length} Clubs · Press ⌘K`;
        clubs.forEach((c) => {
          extra.push({
            title: `${c.emoji || ''} ${c.nameZh || ''} ${c.nameEn || ''}`.trim(),
            url: `/club-detail.html?id=${encodeURIComponent(c.id)}`,
            category: '社团',
            keywords: `${c.id} ${c.categoryEn || ''} ${c.advisor || ''} ${c.section || ''}`
          });
        });
      }
    } catch (err) { /* 网络异常时搜索固定入口仍可用 */ }

    try {
      const res = await fetch('/api/news');
      if (res.ok) {
        const news = await res.json();
        news.forEach((n) => {
          extra.push({
            title: n.title || '未命名新闻',
            url: `/news.html?id=${encodeURIComponent(n.id)}`,
            category: '新闻',
            keywords: `${n.category || ''} ${n.summary || ''} ${n.author || ''}`
          });
        });
      }
    } catch (err) { /* ignore */ }

    index = STATIC_ENTRIES.concat(extra);
  }

  // ---------- 搜索 ----------
  function render(items, query, heading) {
    const box = document.getElementById('searchResultsList');
    if (!box) return;

    if (!items.length) {
      box.innerHTML = `<p style="color:#EF4444;font-size:.88rem;">没有找到「${escapeHtml(query)}」相关的内容，换个关键词试试。</p>`;
      return;
    }

    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:.5rem;max-height:52vh;overflow-y:auto;';

    items.slice(0, 30).forEach((item) => {
      const row = document.createElement('div');
      row.style.cssText = 'padding:.7rem .9rem;background:#F5F5F7;border-radius:10px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:.8rem;';
      row.onmouseover = () => { row.style.background = '#E8E8ED'; };
      row.onmouseout = () => { row.style.background = '#F5F5F7'; };
      row.onclick = () => { window.location.href = item.url; };

      const label = document.createElement('span');
      label.style.cssText = 'font-weight:600;color:#1D1D1F;font-size:.92rem;';
      label.textContent = item.title;
      row.appendChild(label);

      const tag = document.createElement('span');
      tag.style.cssText = 'font-size:.72rem;background:#0071E3;color:#fff;padding:.18rem .5rem;border-radius:6px;white-space:nowrap;';
      tag.textContent = item.category;
      row.appendChild(tag);

      list.appendChild(row);
    });

    box.innerHTML = '';
    if (heading) {
      const head = document.createElement('p');
      head.style.cssText = 'color:#86868B;font-size:.82rem;margin:0 0 .7rem;';
      head.textContent = heading;
      box.appendChild(head);
    }
    box.appendChild(list);
  }

  function handleSearch(keyword) {
    const query = String(keyword || '').trim().toLowerCase();
    const box = document.getElementById('searchResultsList');
    if (!box) return;

    if (!query) {
      render(
        index.slice(0, 10),
        '',
        '热门入口 —— 也可以直接输入关键词，例如「MUN」「篮球」「提案」'
      );
      return;
    }

    const items = index.filter((item) => {
      const haystack = `${item.title} ${item.category} ${item.keywords || ''}`.toLowerCase();
      return haystack.includes(query);
    });
    render(items, query);
  }

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ---------- 开关 ----------
  function openSpotlight() {
    injectStyles();
    const modal = ensureModal();
    modal.style.display = 'flex';
    buildIndex().then(() => {
      const input = document.getElementById('spotlightInput');
      if (input) {
        input.value = '';
        handleSearch('');
        setTimeout(() => input.focus(), 30);
      }
    });
  }

  function closeSpotlight() {
    const modal = document.getElementById('spotlightModal');
    if (modal) modal.style.display = 'none';
  }

  // ---------- 浮动入口 ----------
  function ensureFab() {
    if (document.getElementById('hpaSearchFab')) return;
    const fab = document.createElement('button');
    fab.id = 'hpaSearchFab';
    fab.type = 'button';
    fab.innerHTML = '<span>🔍</span><span>搜索</span><kbd>⌘K</kbd>';
    fab.title = '搜索全站社团、新闻与页面（⌘K）';
    fab.onclick = openSpotlight;
    document.body.appendChild(fab);
    // 本机测试提示条也在左下角，别把搜索入口盖住
    setTimeout(() => {
      const tip = Array.from(document.body.children).find(
        (el) => el.tagName === 'DIV' && (el.textContent || '').includes('本机测试站')
      );
      if (tip) fab.style.bottom = '96px';
    }, 400);
  }

  // ---------- 绑定 ----------
  function bind() {
    injectStyles();
    ensureModal();
    ensureFab();
    // 支持 ?spotlight=1 直接唤起（方便分享/调试）
    if (/[?&]spotlight=1/.test(location.search)) setTimeout(openSpotlight, 300);
    document.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        openSpotlight();
      }
      if (e.key === 'Escape') closeSpotlight();
    });
    buildIndex();
  }

  // 覆盖页面里旧版同名函数，保证每个页面行为一致
  window.openSpotlight = openSpotlight;
  window.closeSpotlight = closeSpotlight;
  window.handleSearch = handleSearch;
  window.hpaSearch = { open: openSpotlight, close: closeSpotlight, refresh: () => { loaded = false; buildIndex(); } };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bind);
  } else {
    bind();
  }
})();