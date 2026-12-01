// 中英双语
// 用法：t('中文', 'English')；静态 HTML 用 data-en / data-en-aria / data-en-title / data-en-ph 标出英文
// 语言：#en / #zh > localStorage 'muyu-lang' > 浏览器语言（zh* 用中文，其余英文）。切换时重载页面（存档在 beforeunload 已写入）
const KEY = 'muyu-lang';
function detect() {
  const h = (location.hash || '').toLowerCase();
  if (h === '#en' || h === '#zh') return h.slice(1);
  try {
    const s = localStorage.getItem(KEY);
    if (s === 'zh' || s === 'en') return s;
  } catch (e) {}
  return /^zh\b/i.test(navigator.language || '') ? 'zh' : 'en';
}
export const LANG = detect();
export const EN = LANG === 'en';
export const t = (zh, en) => (EN ? en : zh);

export function setLang(l) {
  try {
    localStorage.setItem(KEY, l);
  } catch (e) {}
  if (location.hash === '#en' || location.hash === '#zh') history.replaceState(null, '', location.pathname + location.search);
  location.reload();
}

// 开局时调用一次：把带 data-en* 的静态文字换成英文，并接上语言按钮
export function applyStatic(root = document) {
  document.documentElement.lang = EN ? 'en' : 'zh-CN';
  document.documentElement.dataset.lang = LANG;
  if (EN) {
    root.querySelectorAll('[data-en]').forEach((el) => (el.innerHTML = el.dataset.en));
    root.querySelectorAll('[data-en-aria]').forEach((el) => el.setAttribute('aria-label', el.dataset.enAria));
    root.querySelectorAll('[data-en-title]').forEach((el) => (el.title = el.dataset.enTitle));
    root.querySelectorAll('[data-en-ph]').forEach((el) => (el.placeholder = el.dataset.enPh));
  }
  const btn = document.getElementById('btn-lang');
  if (btn) {
    btn.textContent = EN ? '中' : 'EN';
    btn.setAttribute('aria-label', EN ? '切换到中文' : 'Switch to English');
    btn.title = btn.getAttribute('aria-label');
    btn.addEventListener('click', () => setLang(EN ? 'zh' : 'en'));
  }
}
