const i18nData = {
  en: {
    brand_title: "HUA AI HIGH SCHOOL STUDENT UNION",
    brand_subtitle_zh: "华爱融合学院高中部学生会",
    nav_home: "Home",
    nav_about: "Council Structure",
    nav_news: "News & Events",
    nav_clubs: "Clubs & Societies",
    nav_feedback: "Student Voice",
    btn_submit_voice: "Submit Proposal",
    badge_text: "EXCELLENCE · LEADERSHIP · ADVOCACY",
    hero_title: "Empowering Voices.\nElevating Campus Life.",
    hero_subtitle: "The official student-led governance body at HUA AI High School — uniting leadership, fostering talent, and orchestrating vibrant student initiatives.",
    btn_council: "Meet Executive Board",
    btn_clubs: "Explore Societies",
    stat_clubs: "Active Clubs",
    stat_events: "Annual Events",
    stat_resolution: "Proposal Resolution",
    section_title: "Core Student Union Portals",
    section_subtitle: "Seamlessly connect with council departments, registered student societies, and institutional affairs.",
    portal_badge_gov: "GOVERNANCE",
    portal_council_title: "Council & Leadership",
    portal_council_desc: "Meet our Executive Officers, Department Chairs, and explore our structural organizational chart.",
    portal_council_link: "View Structure",
    portal_badge_activities: "ACTIVITIES",
    portal_clubs_title: "Clubs & Merit Badges",
    portal_clubs_desc: "Browse accredited student organizations, register new clubs, and track merit achievements.",
    portal_clubs_link: "Explore Clubs",
    portal_badge_news: "UPDATES",
    portal_news_title: "News & Announcements",
    portal_news_desc: "Stay up to date with official council bulletins, activity recaps, and school-wide announcements.",
    portal_news_link: "Read News",
    portal_badge_advocacy: "ADVOCACY",
    portal_feedback_title: "Student Voice & Proposals",
    portal_feedback_desc: "Submit formal feedback to student representatives and track proposal resolutions in real-time.",
    portal_feedback_link: "Submit Proposal",
    modal_title: "Submit a Student Voice Proposal",
    modal_subtitle: "Your ideas directly influence campus policy, facility improvements, and student life.",
    form_category: "Category",
    cat_facilities: "Campus Facilities & Dining",
    cat_academic: "Academic & School Life",
    cat_events: "Clubs & Event Funding",
    cat_general: "General Suggestion",
    form_title: "Proposal Title",
    form_details: "Detailed Description",
    btn_submit: "Submit Proposal"
  },
  zh: {
    brand_title: "华爱融合学院高中部学生会",
    brand_subtitle_zh: "HUA AI HIGH SCHOOL STUDENT UNION",
    nav_home: "首页",
    nav_about: "学生会架构",
    nav_news: "新闻与活动",
    nav_clubs: "社团天地",
    nav_feedback: "声音与提案",
    btn_submit_voice: "提交提案",
    badge_text: "卓越 · 领导力 · 学生权益",
    hero_title: "代表学生声音 · 服务校园生活",
    hero_subtitle: "华爱融合学院高中部学生会官方平台 —— 汇聚领导才能，服务全校师生，打造精彩校园活动。",
    btn_council: "认识主席团与部门",
    btn_clubs: "探索校园社团",
    stat_clubs: "活跃社团",
    stat_events: "年度活动",
    stat_resolution: "提案解决率",
    section_title: "学生会核心门户",
    section_subtitle: "便捷访问学生会各部门、注册社团与校园公共事务。",
    portal_badge_gov: "组织架构",
    portal_council_title: "学生会架构与部门",
    portal_council_desc: "了解主席团及各部门职责，查看学生会组织架构与成员名录。",
    portal_council_link: "查看架构与部门",
    portal_badge_activities: "社团风采",
    portal_clubs_title: "社团天地与勋章",
    portal_clubs_desc: "浏览全校注册社团、提交新社团创建申请以及查看社团勋章系统。",
    portal_clubs_link: "进入社团天地",
    portal_badge_news: "最新动态",
    portal_news_title: "新闻与活动通知",
    portal_news_desc: "获取学生会最新工作简报、活动预告以及校园新闻回顾。",
    portal_news_link: "阅读最新新闻",
    portal_badge_advocacy: "声音与反馈",
    portal_feedback_title: "学生声音与提案",
    portal_feedback_desc: "直接向学生会提交关于校园建设、学术与生活设施的改进建议。",
    portal_feedback_link: "提交意见提案",
    modal_title: "提交学生意见提案",
    modal_subtitle: "你的建议将直接提交给学生会，推动校园基础设施与生活的改善。",
    form_category: "提案分类",
    cat_facilities: "校园设施与餐饮",
    cat_academic: "学术与校园生活",
    cat_events: "社团与活动资金",
    cat_general: "综合建议",
    form_title: "提案标题",
    form_details: "详细说明",
    btn_submit: "提交提案"
  }
};

function switchLanguage(lang) {
  localStorage.setItem('preferred_lang', lang);
  
  document.querySelectorAll('[data-i18n]').forEach(element => {
    const key = element.getAttribute('data-i18n');
    if (i18nData[lang] && i18nData[lang][key]) {
      element.textContent = i18nData[lang][key];
    }
  });

  const btnEn = document.getElementById('btn-lang-en');
  const btnZh = document.getElementById('btn-lang-zh');
  if (btnEn && btnZh) {
    if (lang === 'zh') {
      btnZh.classList.add('active');
      btnEn.classList.remove('active');
    } else {
      btnEn.classList.add('active');
      btnZh.classList.remove('active');
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const savedLang = localStorage.getItem('preferred_lang') || 'en';
  switchLanguage(savedLang);
});