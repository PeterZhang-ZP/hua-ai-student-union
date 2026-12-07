/* 首页「校园活动」日历：新闻 + 社团动态合并展示
 * - 有活动的日期高亮，点击日期弹出当日活动小卡片
 * - 点击小卡片里的活动直接跳转到对应页面
 */
(function () {
  'use strict';
  if (window.__hpaCalendarReady) return;
  window.__hpaCalendarReady = true;

  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  let events = [];
  let todayStr = '';
  let cursor = null;      // Date，当前显示的月份
  let selectedDate = '';
  let activeCell = null;  // 选中日期 YYYY-MM-DD

  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => new Date(`${s}T00:00:00`);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  function byDate() {
    const map = {};
    events.forEach((e) => {
      (map[e.date] = map[e.date] || []).push(e);
    });
    return map;
  }

  function renderHead() {
    const title = document.getElementById('calTitle');
    if (!title) return;
    title.textContent = `${cursor.getFullYear()} 年 ${cursor.getMonth() + 1} 月`;
  }

  function renderGrid() {
    const grid = document.getElementById('calGrid');
    if (!grid) return;
    const map = byDate();
    const y = cursor.getFullYear();
    const m = cursor.getMonth();
    const first = new Date(y, m, 1);
    const start = new Date(y, m, 1 - first.getDay());
    let html = '';
    let monthCount = 0;

    for (let i = 0; i < 42; i += 1) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      const key = fmt(d);
      const list = map[key] || [];
      const outside = d.getMonth() !== m;
      if (!outside && list.length) monthCount += list.length;

      const cls = ['cal-cell'];
      if (outside) cls.push('other');
      if (key === todayStr) cls.push('today');
      if (list.length) {
        cls.push('has');
        if (list.every((e) => e.source === 'club')) cls.push('club');
      }
      if (key === selectedDate) cls.push('active');

      const dots = list.length
        ? `<span class="cal-dots">${list.slice(0, 3).map((e) => `<i class="${e.source === 'club' ? 'dot-club' : 'dot-news'}"></i>`).join('')}</span>`
        : '';

      html += `<button type="button" class="${cls.join(' ')}" data-date="${key}" ${list.length ? '' : 'tabindex="-1"'} aria-label="${key}${list.length ? `，${list.length} 个活动` : ''}"><span>${d.getDate()}</span>${dots}</button>`;
    }
    grid.innerHTML = html;

    const count = document.getElementById('calMonthCount');
    if (count) count.textContent = monthCount ? `本月 ${monthCount} 场活动` : '本月暂无活动';

    renderAgenda();
  }

  const byTime = (a, b) => String(a.time || '').localeCompare(String(b.time || ''));

  function agendaItem(e) {
    const past = e.date < todayStr ? ' is-past' : '';
    const d = parse(e.date);
    const label = `${d.getMonth() + 1}/${d.getDate()}${e.time ? ` ${esc(e.time)}` : ''}`;
    return `<a class="cal-agenda-item${past}" href="${e.url}">
        <span class="cal-agenda-date">${label}</span>
        <span class="cal-agenda-title">${e.source === 'club' ? esc(e.emoji || '🎯') : '📰'} ${esc(e.title)}</span>
      </a>`;
  }

  function renderAgenda() {
    const agenda = document.getElementById('calAgenda');
    const title = document.getElementById('calAgendaTitle');
    const reset = document.getElementById('calAgendaReset');
    if (!agenda) return;

    if (selectedDate) {
      const list = events.filter((e) => e.date === selectedDate).sort(byTime);
      if (title) {
        const d = parse(selectedDate);
        title.textContent = `${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${list.length} 场活动`;
      }
      if (reset) reset.style.display = 'inline-block';
      agenda.innerHTML = list.map(agendaItem).join('');
      agenda.scrollTop = 0;
      return;
    }

    if (reset) reset.style.display = 'none';
    if (title) title.textContent = events.length ? `全部活动 / ALL · ${events.length} 场` : '全部活动 / ALL';
    if (!events.length) {
      agenda.innerHTML = '<p class="cal-empty">还没有活动排期。宣传部或社团发文时填上「活动举办日期」，就会自动高亮到日历上。</p>';
      return;
    }
    // 未选日期时：先列还没结束的活动（按时间正序），已结束的活动排在后面（倒序）
    const ordered = events.slice().sort((a, b) => {
      const ap = a.date < todayStr;
      const bp = b.date < todayStr;
      if (ap !== bp) return ap ? 1 : -1;
      return ap ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
    });
    agenda.innerHTML = ordered.map(agendaItem).join('');
  }

  function closePop() {
    activeCell = null;
    const pop = document.getElementById('calPop');
    if (pop) {
      pop.style.display = 'none';
      pop.innerHTML = '';
    }
  }

  function showPop(cell, dateKey) {
    const pop = document.getElementById('calPop');
    const wrap = document.getElementById('calWrap');
    if (!pop || !wrap) return;
    const list = events.filter((e) => e.date === dateKey);
    if (!list.length) { closePop(); return; }

    const d = parse(dateKey);
    pop.innerHTML = `
      <div class="cal-pop-head">${d.getMonth() + 1} 月 ${d.getDate()} 日 · ${WEEK[d.getDay()]} · ${list.length} 场</div>
      ${list.slice(0, 4).map((e) => `
        <a class="cal-pop-item" href="${e.url}" title="点击进入活动详情">
          <span class="cal-pop-tag ${e.source === 'club' ? 'tag-club' : 'tag-news'}">${e.source === 'club' ? esc(String(e.clubName || '社团').split(/[\s(（]/)[0].slice(0, 6)) : '新闻'}</span>
          <span class="cal-pop-title">${esc(e.title)}</span>
          <span class="cal-pop-go">→</span>
        </a>`).join('')}
      ${list.length > 4 ? `<div class="cal-pop-more">还有 ${list.length - 4} 场，去新闻页看全部</div>` : ''}
    `;
    pop.style.display = 'block';

    // 弹窗挂在 body 上做 fixed 定位，避免被卡片裁切/压层
    const place = () => {
      const cellRect = cell.getBoundingClientRect();
      const popRect = pop.getBoundingClientRect();
      const card = document.querySelector('.events-card');
      const cardRect = card ? card.getBoundingClientRect() : null;
      let left = cellRect.left + cellRect.width / 2 - popRect.width / 2;
      const minLeft = cardRect ? cardRect.left + 10 : 8;
      const maxLeft = cardRect ? cardRect.right - popRect.width - 10 : window.innerWidth - popRect.width - 8;
      left = Math.max(minLeft, Math.min(left, maxLeft));
      let top = cellRect.bottom + 8;
      if (top + popRect.height > window.innerHeight - 8) {
        top = Math.max(8, cellRect.top - popRect.height - 8);
      }
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    };
    activeCell = cell;
    place();
    requestAnimationFrame(place);
    setTimeout(place, 300);
  }

  function bind() {
    const prev = document.getElementById('calPrev');
    const next = document.getElementById('calNext');
    const grid = document.getElementById('calGrid');
    if (!grid) return;

    if (prev) prev.onclick = () => { cursor.setMonth(cursor.getMonth() - 1); selectedDate = ''; closePop(); renderHead(); renderGrid(); };
    if (next) next.onclick = () => { cursor.setMonth(cursor.getMonth() + 1); selectedDate = ''; closePop(); renderHead(); renderGrid(); };

    grid.onclick = (e) => {
      const cell = e.target.closest('.cal-cell');
      if (!cell) return;
      const key = cell.dataset.date;
      const list = events.filter((ev) => ev.date === key);
      if (!list.length) { selectedDate = ''; closePop(); renderGrid(); return; }
      if (selectedDate === key) { selectedDate = ''; closePop(); renderGrid(); return; }
      selectedDate = key;
      renderGrid();
      const fresh = grid.querySelector(`.cal-cell[data-date="${key}"]`);
      if (fresh) showPop(fresh, key);
    };

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#calWrap')) closePop();
    });
    window.addEventListener('resize', () => {
      if (!activeCell) return;
      const pop = document.getElementById('calPop');
      if (!pop || pop.style.display === 'none') return;
      const cellRect = activeCell.getBoundingClientRect();
      const popRect = pop.getBoundingClientRect();
      let left = cellRect.left + cellRect.width / 2 - popRect.width / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - popRect.width - 8));
      let top = cellRect.bottom + 8;
      if (top + popRect.height > window.innerHeight - 8) top = Math.max(8, cellRect.top - popRect.height - 8);
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;
    });
    window.addEventListener('scroll', () => { if (activeCell) closePop(); }, true);
  }

  window.__hpaCalendarReset = () => {
    selectedDate = '';
    closePop();
    renderGrid();
  };

  async function init() {
    if (!document.getElementById('calGrid')) return;
    const now = new Date();
    cursor = new Date(now.getFullYear(), now.getMonth(), 1);
    todayStr = fmt(now);

    const popEl = document.getElementById('calPop');
    if (popEl && popEl.parentElement !== document.body) document.body.appendChild(popEl);

    renderHead();
    renderGrid();
    bind();

    try {
      const res = await fetch('/api/events');
      if (!res.ok) throw new Error('events unavailable');
      const data = await res.json();
      events = Array.isArray(data.events) ? data.events : [];
      if (data.today) todayStr = data.today;
      // 默认跳到最近一场活动所在月份，方便一进站就看到内容
      if (events.length) {
        const upcoming = events.find((e) => e.date >= todayStr) || events[events.length - 1];
        const d = parse(upcoming.date);
        if (d.getMonth() !== cursor.getMonth() || d.getFullYear() !== cursor.getFullYear()) {
          cursor = new Date(d.getFullYear(), d.getMonth(), 1);
        }
      }
      events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      todayStr = fmt(new Date());
      renderHead();
      renderGrid();

      const mid = (location.search.match(/[?&]cal=(\d{4}-\d{2}-\d{2})/) || [])[1];
      if (mid) {
        const openDay = () => {
          const target = events.find((ev) => ev.date === mid);
          if (!target) return;
          selectedDate = mid;
          renderGrid();
          const cell = document.getElementById('calGrid').querySelector(`.cal-cell[data-date="${mid}"]`);
          if (cell) showPop(cell, mid);
        };
        if (document.readyState === 'complete') setTimeout(openDay, 200);
        else window.addEventListener('load', () => setTimeout(openDay, 200));
      }
    } catch (err) {
      const count = document.getElementById('calMonthCount');
      if (count) count.textContent = '活动排期加载失败，请刷新';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();