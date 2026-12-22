(() => {
'use strict';
const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => /^(https?:\/\/|assets\/)/i.test(u || '') ? u : '';
const icon = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const MONTHS = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
const DAYS = ['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس'];
const CATS = {survey: 'أدوات المساحة', lab: 'تجهيزات المعمل', draw: 'أدوات الرسم'};
const OPEN = 8, CLOSE = 14, MAX_WEEKS = 9;          // مطابقة لما في firestore.rules
const HOURS = Array.from({length: CLOSE - OPEN}, (_, i) => OPEN + i);
const LS = 'technoMapContent_v1';

/* ---------- الحالة ---------- */
const cfg = window.FIREBASE_CONFIG || {};
const online = !!(cfg.apiKey && cfg.projectId);
let db, auth, isAdmin = false, bookings = [];
let data = structuredClone(window.SITE_CONTENT);
if (!online) { try { data = JSON.parse(localStorage.getItem(LS)) || data; } catch {} }

/* ---------- التواريخ (بتوقيت عُمان) ---------- */
const muscat = () => new Date(Date.now() + 4 * 3600e3);
const iso = d => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const dow = s => new Date(s + 'T00:00:00Z').getUTCDay();
const dayMonth = s => `${+s.slice(8)} ${MONTHS[+s.slice(5, 7) - 1]}`;
const longDate = s => `${DAYS[dow(s)]} ${dayMonth(s)} ${s.slice(0, 4)}`;
const hourTxt = h => `${h > 12 ? h - 12 : h}:00 ${h < 12 ? 'ص' : 'م'}`;
const rangeTxt = (a, b) => `من ${hourTxt(a)} إلى ${hourTxt(b)}`;
const niceDate = s => { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s || ''); return m && MONTHS[m[2] - 1] ? `${+m[3]} ${MONTHS[m[2] - 1]} ${m[1]}` : s; };
const isPast = (d, h) => { const n = muscat(); return d < iso(n) || (d === iso(n) && h <= n.getUTCHours()); };

/* ---------- الحفظ ---------- */
let toastT;
function toast(msg) { $('toast').textContent = msg; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 3500); }
async function save(next) {
  if (online) {
    try { await FB.setDoc(FB.doc(db, 'site', 'content'), next); }
    catch (e) { console.error(e); toast('تعذّر الحفظ. تحقق من الاتصال ومن صلاحيات حسابك.'); return false; }
  } else localStorage.setItem(LS, JSON.stringify(next));
  data = next; render(); toast(online ? 'حُفظ التعديل ونُشر للزوار' : 'حُفظ التعديل على هذا الجهاز');
  return true;
}

/* ---------- العرض ---------- */
const editBtns = (type, id) => `<span class="edit-btns"><button type="button" data-edit="${type}" data-id="${esc(id)}" aria-label="تعديل">${icon('edit')}</button><button type="button" class="del" data-del="${type}" data-id="${esc(id)}" aria-label="حذف">${icon('trash')}</button></span>`;
const empty = t => `<p class="empty">${t}</p>`;
let cat = '', folderId = null;
const wanted = new Set();

function render() {
  document.body.classList.toggle('admin', isAdmin);
  $('newsList').innerHTML = data.news.map(n => `<article><time>${esc(niceDate(n.date))}</time><div><h3>${esc(n.title)}</h3><p>${esc(n.content)}</p>${safeUrl(n.img) ? `<img src="${esc(n.img)}" alt="" loading="lazy">` : ''}</div>${editBtns('news', n.id)}</article>`).join('') || empty('لا توجد أخبار حاليًا.');
  $('labHours').innerHTML = esc(data.lab.hours).replace(/\n/g, '<br>');
  $('labLocation').innerHTML = data.lab.labs.map(l => (data.lab.labs.length > 1 ? esc(l.name) + ': ' : '') + esc(l.location)).join('<br>');
  $('labNews').innerHTML = data.lab.news.map(n => `<div class="lab-news"><div><b>${esc(n.title)}</b><small>${esc(niceDate(n.date))}</small>${esc(n.content)}</div>${editBtns('labNews', n.id)}</div>`).join('');
  $('catChips').innerHTML = [['', 'الكل'], ...Object.entries(CATS)].map(([k, v]) => `<button type="button" data-cat="${k}" aria-pressed="${k === cat}">${v}</button>`).join('');
  renderTools(); renderVideos();
  $('atlasList').innerHTML = data.atlases.map(a => `<div class="atlas">${safeUrl(a.img) ? `<img src="${esc(a.img)}" alt="غلاف ${esc(a.title)}" loading="lazy">` : ''}<div><h3>${esc(a.title)}</h3><p>${esc(a.desc)}</p><div class="row">${safeUrl(a.url) ? `<a class="btn" href="${esc(a.url)}" target="_blank" rel="noopener">${icon('book')}تصفّح الأطلس</a>` : ''}${editBtns('atlases', a.id)}</div></div></div>`).join('') || empty('لا توجد أطالس مضافة حاليًا.');
  $('fileList').innerHTML = data.files.map(f => `<li><span class="cov">${safeUrl(f.img) ? `<img src="${esc(f.img)}" alt="" loading="lazy">` : icon('file')}</span><div class="t"><h3>${esc(f.name)}</h3><small>${esc(niceDate(f.date))} · ${f.type === 'OTHER' ? 'ملف' : esc(f.type)}</small></div>${editBtns('files', f.id)}${safeUrl(f.url) ? `<a class="btn sm plain" href="${esc(f.url)}" target="_blank" rel="noopener" aria-label="تنزيل ${esc(f.name)}">${icon('download')}<span>تنزيل</span></a>` : ''}</li>`).join('') || empty('لا توجد ملفات حاليًا.');
  $('achList').innerHTML = data.achievements.map(a => `<li>${icon('trophy')}<span>${esc(a.title)}</span>${editBtns('achievements', a.id)}</li>`).join('');
  $('teamList').innerHTML = data.members.map(m => `<li><span class="av" aria-hidden="true">${safeUrl(m.img) ? `<img src="${esc(m.img)}" alt="">` : esc(m.name.replace(/^(د|أ|م)\.\s*/, '').charAt(0))}</span><div><h3>${esc(m.name)}</h3><p>${esc(m.role)}</p></div>${editBtns('members', m.id)}</li>`).join('');
  const s = data.social || {};
  $('social').innerHTML = [['x', 'منصة إكس'], ['instagram', 'إنستغرام'], ['youtube', 'يوتيوب']].filter(([k]) => safeUrl(s[k])).map(([k, t]) => `<a href="${esc(s[k])}" target="_blank" rel="noopener">${t}</a>`).join('');
  renderLabs(); renderWeek();
}

const norm = s => String(s || '').toLowerCase().replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
function renderTools() {
  const q = norm($('toolSearch').value.trim());
  const list = data.lab.inventory.filter(t => (!cat || t.cat === cat) && (!q || norm([t.name, t.en, t.desc].join(' ')).includes(q)));
  $('toolList').innerHTML = list.map(t => {
    const on = wanted.has(String(t.id));
    return `<article class="tool${on ? ' on' : ''}"><div class="pic${t.id === '2.7' ? ' full' : ''}">${safeUrl(t.img) ? `<img src="${esc(t.img)}" alt="${esc(t.name)}" loading="lazy">` : icon('map')}</div>${editBtns('inventory', t.id)}<div class="txt"><h3>${esc(t.name)}</h3><span class="en">${esc(t.en)}</span><p>${esc(t.desc)}</p><div class="bot"><span>العدد: <b>${esc(t.count)}</b></span>${/^2\.[678]$/.test(t.id) ? '' : `<button type="button" class="btn sm ${on ? '' : 'plain'}" data-want="${esc(t.id)}" aria-pressed="${on}" aria-label="أضف ${esc(t.name)} للزيارة">${icon(on ? 'check' : 'plus')}${on ? 'أُضيفت' : 'أضف للزيارة'}</button>`}</div></div></article>`;
  }).join('') || empty('لا توجد أداة بهذا الاسم. جرّب كلمة أخرى أو اختر «الكل».');
  const names = data.lab.inventory.filter(t => wanted.has(String(t.id)));
  $('fTools').innerHTML = names.length ? `<b>الأدوات المطلوبة</b><div class="picked">${names.map(t => `<button type="button" data-want="${esc(t.id)}" aria-label="إزالة ${esc(t.name)}">${esc(t.name)}${icon('x')}</button>`).join('')}</div>` : '';
}

function renderVideos() {
  const fs = data.videoFolders;
  if (!fs.some(f => f.id === folderId)) folderId = fs[0]?.id ?? null;
  $('folderTabs').innerHTML = fs.map(f => `<button type="button" data-folder="${f.id}" aria-pressed="${f.id === folderId}">${esc(f.name)} (${f.videos.length})</button>${f.id === folderId ? editBtns('folder', f.id) : ''}`).join('') || empty('لا توجد مجلدات حاليًا.');
  const f = fs.find(f => f.id === folderId);
  $('videoList').innerHTML = !f ? '' : f.videos.map(v => `<li><button type="button" class="vplay" data-play="${v.id}"><span>${icon('play')}</span>${esc(v.title)}</button>${editBtns('videos', v.id)}${safeUrl(v.downloadUrl || v.url) ? `<a href="${esc(v.downloadUrl || v.url)}" target="_blank" rel="noopener" aria-label="تنزيل ${esc(v.title)}">${icon('download')}</a>` : ''}</li>`).join('') || empty('هذا المجلد فارغ.');
}

/* ---------- النافذة المنبثقة ---------- */
const dlg = $('dlg');
function openDlg(title, html, wide) { $('dlgTitle').textContent = title; $('dlgBody').innerHTML = html; dlg.classList.toggle('wide', !!wide); if (!dlg.open) dlg.showModal(); }
dlg.addEventListener('close', () => { $('dlgBody').innerHTML = ''; });
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

function playVideo(id) {
  const v = data.videoFolders.flatMap(f => f.videos).find(v => String(v.id) === id); if (!v) return;
  const url = safeUrl(v.url), yt = /(?:youtu\.be\/|v=|embed\/|shorts\/)([\w-]{11})/.exec(url);
  const media = /youtu/.test(url) && yt ? `<iframe src="https://www.youtube-nocookie.com/embed/${yt[1]}?autoplay=1" allow="autoplay; fullscreen" allowfullscreen title="${esc(v.title)}"></iframe>` : /\.(mp4|mov|webm)(\?|$)/i.test(url) ? `<video src="${esc(url)}" controls autoplay playsinline></video>` : '';
  openDlg(v.title, `${media}<a class="btn plain" href="${esc(url)}" target="_blank" rel="noopener">${icon('ext')}فتح في صفحة مستقلة</a>`, true);
}

/* ---------- الإضافة والتعديل ---------- */
const F = (k, label, o = {}) => ({k, label, ...o});
const today = () => iso(muscat());
const FORMS = {
  news: ['خبر', [F('title', 'العنوان', {req: 1}), F('content', 'التفاصيل', {area: 1}), F('date', 'التاريخ', {def: today}), F('img', 'رابط صورة (اختياري)', {url: 1})]],
  labNews: ['خبر للمعمل', [F('title', 'العنوان', {req: 1}), F('content', 'التفاصيل', {area: 1}), F('date', 'التاريخ', {def: today})]],
  labs: ['معمل', [F('name', 'اسم المعمل', {req: 1}), F('location', 'الموقع', {req: 1})]],
  inventory: ['أداة', [F('name', 'الاسم', {req: 1}), F('en', 'الاسم بالإنجليزية'), F('cat', 'التصنيف', {opts: CATS}), F('desc', 'وصف مختصر', {area: 1}), F('count', 'العدد المتوفر', {req: 1}), F('img', 'رابط الصورة (اختياري)', {url: 1})]],
  atlases: ['أطلس', [F('title', 'العنوان', {req: 1}), F('desc', 'الوصف', {area: 1}), F('url', 'رابط الأطلس (PDF)', {url: 1, req: 1}), F('img', 'رابط صورة الغلاف (اختياري)', {url: 1})]],
  folder: ['مجلد', [F('name', 'اسم المجلد', {req: 1})]],
  videos: ['فيديو', [F('title', 'عنوان الفيديو', {req: 1}), F('url', 'رابط المشاهدة (YouTube أو Google Cloud)', {url: 1, req: 1}), F('downloadUrl', 'رابط التنزيل إن اختلف (اختياري)', {url: 1})]],
  achievements: ['إنجاز', [F('title', 'وصف الإنجاز', {req: 1, area: 1})]],
  files: ['ملف', [F('name', 'اسم الملف', {req: 1}), F('type', 'النوع', {opts: {PDF: 'PDF', DOCX: 'Word', XLSX: 'Excel', ZIP: 'ZIP', OTHER: 'أخرى'}}), F('url', 'رابط التنزيل', {url: 1, req: 1}), F('date', 'التاريخ', {def: today}), F('img', 'رابط صورة الغلاف (اختياري)', {url: 1})]],
  members: ['عضو', [F('name', 'الاسم', {req: 1}), F('role', 'المسمى الوظيفي'), F('img', 'رابط الصورة (اختياري)', {url: 1})]],
};
const APPEND = ['folder', 'videos', 'inventory', 'labs', 'members', 'atlases'];
const listOf = (d, type) => type === 'folder' ? d.videoFolders : type === 'videos' ? d.videoFolders.find(f => f.id === folderId)?.videos : type === 'labNews' ? d.lab.news : type === 'inventory' || type === 'labs' ? d.lab[type] : d[type];

function fieldsForm(title, fields, item, onSave) {
  openDlg(title, `<form class="dform" novalidate>${fields.map(f => {
    const v = item?.[f.k] ?? (f.def ? f.def() : '');
    return `<label>${f.label}${f.opts ? `<select name="${f.k}">${Object.entries(f.opts).map(([k, t]) => `<option value="${k}"${k === v ? ' selected' : ''}>${t}</option>`).join('')}</select>` : f.area ? `<textarea name="${f.k}" rows="3">${esc(v)}</textarea>` : `<input name="${f.k}" value="${esc(v)}"${f.url ? ' dir="ltr"' : ''}>`}</label>`;
  }).join('')}<p class="err" role="alert"></p><button class="btn">حفظ</button></form>`);
  const form = $('dlgBody').firstElementChild;
  form.onsubmit = async e => {
    e.preventDefault();
    const out = {}, err = form.querySelector('.err');
    for (const f of fields) {
      const v = form.elements[f.k].value.trim();
      if (f.req && !v) { err.textContent = `اكتب ${f.label}.`; form.elements[f.k].focus(); return; }
      if (f.url && v && !safeUrl(v)) { err.textContent = 'يجب أن يبدأ الرابط بـ https://'; form.elements[f.k].focus(); return; }
      out[f.k] = v;
    }
    const b = form.querySelector('.btn'); b.disabled = true;
    if (await onSave(out)) dlg.close(); else b.disabled = false;
  };
}
function editItem(type, id) {
  if (type === 'videos' && folderId === null) return toast('أنشئ مجلدًا أولًا');
  const [label, fields] = FORMS[type];
  const cur = id && listOf(data, type).find(x => String(x.id) === id);
  fieldsForm((cur ? 'تعديل ' : 'إضافة ') + label, fields, cur, vals => {
    const next = structuredClone(data), list = listOf(next, type);
    if (cur) Object.assign(list.find(x => String(x.id) === id), vals);
    else {
      const item = {id: type === 'labs' ? 'lab-' + Date.now() : Date.now(), ...vals};
      if (type === 'folder') item.videos = [];
      APPEND.includes(type) ? list.push(item) : list.unshift(item);
    }
    return save(next);
  });
}
function deleteItem(type, id) {
  if (type === 'labs' && data.lab.labs.length === 1) return toast('لا يمكن حذف المعمل الوحيد');
  if (!confirm(type === 'folder' ? 'حذف المجلد وكل ما فيه؟' : 'حذف هذا العنصر؟')) return;
  const next = structuredClone(data), list = listOf(next, type);
  list.splice(list.findIndex(x => String(x.id) === id), 1);
  save(next);
}

/* ---------- جدول الحجز ---------- */
const firstWeek = (() => { const t = today(), d = dow(t); return d > 4 || (d === 4 && isPast(t, CLOSE - 1)) ? addDays(t, 7 - d) : addDays(t, -d); })();
let week = 0, labId = data.lab.labs[0]?.id, sel = null, activeDay = null, slots = new Set(), slotsReady = !online, unsubSlots;
const weekDays = () => DAYS.map((_, i) => addDays(addDays(firstWeek, week * 7), i));
const slotId = (d, h) => `${labId}_${d}_${h}`;
const isFree = (d, h) => slotsReady && !slots.has(slotId(d, h)) && !isPast(d, h);

function renderLabs() {
  if (!data.lab.labs.some(l => l.id === labId)) labId = data.lab.labs[0]?.id;
  $('labChoices').innerHTML = data.lab.labs.map(l => `<label class="lab-opt"><input type="radio" name="lab" value="${esc(l.id)}"${l.id === labId ? ' checked' : ''}><span><b>${esc(l.name)}</b><small>${esc(l.location)}</small></span>${editBtns('labs', l.id)}</label>`).join('');
}
function renderWeek() {
  const ds = weekDays();
  if (!ds.includes(activeDay)) activeDay = ds.find(d => HOURS.some(h => isFree(d, h))) || ds.find(d => !isPast(d, CLOSE - 1)) || ds[0];
  $('weekLabel').textContent = `${dayMonth(ds[0])} إلى ${dayMonth(ds[4])} ${ds[4].slice(0, 4)}`;
  $('weekPrev').disabled = week === 0; $('weekNext').disabled = week === MAX_WEEKS - 1;
  $('dayTabs').innerHTML = ds.map((d, i) => `<button type="button" data-day="${d}" aria-pressed="${d === activeDay}">${DAYS[i]}<small>${+d.slice(8)}/${+d.slice(5, 7)}</small></button>`).join('');
  let html = '<span class="corner"></span>' + ds.map((d, i) => `<div class="dh">${DAYS[i]}<small>${dayMonth(d)}</small></div>`).join('');
  for (const h of HOURS) {
    html += `<div class="hh">${hourTxt(h)}</div>`;
    ds.forEach(d => {
      const s = sel && sel.date === d && h >= sel.from && h < sel.to;
      const [c, t] = s ? ['sel', 'اختيارك'] : isPast(d, h) ? ['past', 'انتهى'] : slots.has(slotId(d, h)) ? ['busy', 'محجوز'] : ['free', slotsReady ? 'متاح' : '…'];
      html += `<button type="button" class="cell ${c}${d === activeDay ? ' day-on' : ''}" data-d="${d}" data-h="${h}"${s || isFree(d, h) ? '' : ' disabled'} aria-pressed="${!!s}" aria-label="${longDate(d)}، ${rangeTxt(h, h + 1)}، ${t}">${t}</button>`;
    });
  }
  const f = document.activeElement?.dataset, keep = f?.h && `[data-d="${f.d}"][data-h="${f.h}"]`;
  $('week').innerHTML = html;
  if (keep) $('week').querySelector(keep)?.focus();
  renderPick();
}
function renderPick() {
  const lab = data.lab.labs.find(l => l.id === labId), from = $('fFrom'), to = $('fTo');
  $('pick').innerHTML = sel ? `<b>${longDate(sel.date)}</b>${rangeTxt(sel.from, sel.to)}، ${esc(lab?.name)}` : '<b>اختر اليوم والوقت من الجدول</b>اضغط ساعة البداية ثم ساعة النهاية.';
  from.disabled = to.disabled = !sel;
  if (!sel) { from.innerHTML = to.innerHTML = '<option>–</option>'; return; }
  from.innerHTML = HOURS.filter(h => isFree(sel.date, h)).map(h => `<option value="${h}"${h === sel.from ? ' selected' : ''}>${hourTxt(h)}</option>`).join('');
  const ends = []; for (let h = sel.from; h < CLOSE && isFree(sel.date, h); h++) ends.push(h + 1);
  to.innerHTML = ends.map(h => `<option value="${h}"${h === sel.to ? ' selected' : ''}>${hourTxt(h)}</option>`).join('');
}
function pickHour(d, h) {
  const span = (a, b) => { for (let x = a; x < b; x++) if (!isFree(d, x)) return false; return true; };
  if (sel?.date === d && sel.to - sel.from === 1 && h === sel.from) sel = null;
  else if (sel?.date === d && h >= sel.to && span(sel.from, h + 1)) sel.to = h + 1;
  else if (sel?.date === d && h < sel.from && span(h, sel.to)) sel.from = h;
  else sel = {date: d, from: h, to: h + 1};
  activeDay = d; $('formErr').textContent = ''; renderWeek();
}
function dropIfTaken() {
  if (!sel) return;
  for (let h = sel.from; h < sel.to; h++) if (!isFree(sel.date, h)) { sel = null; $('formErr').textContent = 'حُجز الوقت الذي اخترته قبل قليل. اختر وقتًا آخر.'; return; }
}
let saving = false;
const NO_SLOTS = 'تعذّر تحميل مواعيد الحجز. تحقق من اتصال الإنترنت وحدّث الصفحة بعد قليل.';
let slotsT;
function watchSlots() {
  if (!online) return;
  clearTimeout(slotsT); slotsT = setTimeout(() => { if (!slotsReady) showNotice(NO_SLOTS); }, 10000);
  unsubSlots?.(); slotsReady = false; slots = new Set();
  const ds = weekDays();
  unsubSlots = FB.onSnapshot(FB.query(FB.collection(db, 'slots'), FB.where('date', '>=', ds[0]), FB.where('date', '<=', ds[4])), s => {
    slots = new Set(s.docs.map(d => d.id)); slotsReady = true; $('bookingNotice').hidden = true;
    if (!saving) dropIfTaken();
    renderWeek();
  }, e => { console.error(e); showNotice(NO_SLOTS); });
  renderWeek();
}
function showNotice(t) { $('bookingNotice').textContent = t; $('bookingNotice').hidden = false; }

const latin = s => s.replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d));
function readForm() {
  const v = {name: $('fName').value.trim(), org: $('fOrg').value.trim(), phone: latin($('fPhone').value).replace(/[\s-]/g, '').replace(/^(\+|00)?968(?=\d{8}$)/, ''), count: +$('fCount').value, purpose: $('fPurpose').value.trim()};
  document.querySelectorAll('#bookForm [aria-invalid]').forEach(e => e.removeAttribute('aria-invalid'));
  const bad = (id, msg) => { if (id) { $(id).setAttribute('aria-invalid', 'true'); $(id).focus(); } $('formErr').textContent = msg; };
  if (!sel) return bad(null, $('formErr').textContent || 'اختر اليوم والوقت من الجدول أولًا.');
  if (v.name.length < 3) return bad('fName', 'اكتب اسمك الكامل.');
  if (v.org.length < 2) return bad('fOrg', 'اكتب اسم المدرسة أو الجهة.');
  if (!/^\d{8}$/.test(v.phone)) return bad('fPhone', 'اكتب رقم هاتف من 8 أرقام.');
  if (!Number.isInteger(v.count) || v.count < 1 || v.count > 200) return bad('fCount', 'اكتب عدد الزوار بين 1 و200.');
  $('formErr').textContent = ''; return v;
}
async function submitBooking(e) {
  e.preventDefault();
  if (!online || saving) return;
  const v = readForm(); if (!v) return;
  const lab = data.lab.labs.find(l => l.id === labId);
  const b = {lab: labId, labName: lab.name, date: sel.date, from: sel.from, to: sel.to, ...v, tools: data.lab.inventory.filter(t => wanted.has(String(t.id))).map(t => t.name), status: 'confirmed'};
  const ref = FB.doc(FB.collection(db, 'bookings'));
  const refs = HOURS.filter(h => h >= b.from && h < b.to).map(h => [h, FB.doc(db, 'slots', slotId(b.date, h))]);
  const btn = $('bookBtn'); saving = true; btn.disabled = true; btn.textContent = 'جارٍ الحفظ…';
  try {
    await FB.runTransaction(db, async tx => {
      for (const [, r] of refs) if ((await tx.get(r)).exists()) throw new Error('taken');
      tx.set(ref, {...b, createdAt: FB.serverTimestamp()});
      for (const [hour, r] of refs) tx.set(r, {lab: b.lab, date: b.date, hour, booking: ref.id});
    });
    sel = null; wanted.clear(); $('bookForm').reset(); renderTools();
    ticket(b, lab, ref.id);
  } catch (err) {
    console.error(err);
    if (err.message === 'taken') { sel = null; $('formErr').textContent = 'سبقك شخص آخر إلى هذا الوقت. اختر وقتًا آخر.'; }
    else $('formErr').textContent = err.code === 'permission-denied' ? 'لم يُقبل الحجز. ربما حُجز الوقت أو انتهى، فاختر وقتًا آخر.' : 'لم يكتمل الحجز. تحقق من اتصال الإنترنت ثم حاول مرة أخرى.';
  } finally { saving = false; btn.disabled = false; btn.textContent = 'حفظ الحجز'; renderWeek(); }
}
function ticket(b, lab, id) {
  const line = (k, v) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`, no = id.slice(0, 6).toUpperCase();
  openDlg('تم حفظ حجزك', `<dl class="ticket">${line('رقم الحجز', no)}${line('المعمل', lab.name)}${line('الموقع', lab.location)}${line('اليوم', longDate(b.date))}${line('الوقت', rangeTxt(b.from, b.to))}${line('باسم', b.name)}${b.tools.length ? line('الأدوات', b.tools.join('، ')) : ''}</dl><div class="row"><button type="button" class="btn" id="icsBtn">${icon('cal')}أضف إلى التقويم</button><button type="button" class="btn plain" data-act="close">تم</button></div>`);
  $('icsBtn').onclick = () => {
    const p = n => String(n).padStart(2, '0'), at = h => b.date.replace(/-/g, '') + 'T' + p(h - 4) + '0000Z', t = s => s.replace(/([\\;,])/g, '\\$1');
    download(`lab-${no}.ics`, ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TechnoMap//Lab//AR', 'BEGIN:VEVENT', `UID:${id}@technomap`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${at(b.from)}`, `DTEND:${at(b.to)}`, `SUMMARY:${t('زيارة ' + lab.name)}`, `LOCATION:${t(lab.location)}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'), 'text/calendar');
  };
}
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }

/* ---------- الإدارة ---------- */
let unsubBookings;
function setAdmin(on) {
  isAdmin = on; $('adminbar').hidden = !on; document.querySelector('.nav-admin').hidden = on;
  $('adminBookings').hidden = $('adminBookingsLink').hidden = !(on && online); $('exportBtn').hidden = online;
  $('adminMsg').textContent = online ? 'وضع الإدارة: تعديلاتك تُنشر للزوار فورًا.' : 'وضع الإدارة: التعديلات محفوظة على هذا الجهاز. لنشرها نزّل ملف المحتوى وارفعه إلى GitHub.';
  unsubBookings?.(); unsubBookings = null;
  if (on && online) unsubBookings = FB.onSnapshot(FB.query(FB.collection(db, 'bookings'), FB.where('date', '>=', today()), FB.orderBy('date')), s => {
    bookings = s.docs.map(d => ({id: d.id, ...d.data()})).filter(b => b.status !== 'cancelled').sort((a, b) => a.date.localeCompare(b.date) || a.from - b.from); renderBookings();
  }, e => { console.error(e); toast('تعذّر تحميل الحجوزات'); });
  render();
}
function renderBookings() {
  $('bookingRows').innerHTML = bookings.map(b => `<tr><td class="nw">${longDate(b.date)}<small>${b.id.slice(0, 6).toUpperCase()}</small></td><td class="nw">${hourTxt(b.from)} – ${hourTxt(b.to)}</td><td>${esc(b.labName)}</td><td>${esc(b.name)}<small>${esc(b.org)}</small></td><td><a href="tel:+968${esc(b.phone)}" dir="ltr">${esc(b.phone)}</a></td><td>${esc(b.count)}</td><td>${esc(b.purpose) || '–'}${b.tools.length ? `<small>${esc(b.tools.join('، '))}</small>` : ''}</td><td><button type="button" class="btn sm danger" data-cancel="${b.id}">إلغاء الحجز</button></td></tr>`).join('') || '<tr><td colspan="8">لا توجد حجوزات قادمة.</td></tr>';
}
async function cancelBooking(id) {
  const b = bookings.find(b => b.id === id);
  if (!b || !confirm(`إلغاء حجز ${b.name} يوم ${longDate(b.date)}؟ سيصبح الوقت متاحًا لغيره.`)) return;
  try {
    await FB.runTransaction(db, async tx => {
      tx.update(FB.doc(db, 'bookings', id), {status: 'cancelled'});
      for (let h = b.from; h < b.to; h++) tx.delete(FB.doc(db, 'slots', `${b.lab}_${b.date}_${h}`));
    });
    toast('أُلغي الحجز');
  } catch (e) { console.error(e); toast('تعذّر إلغاء الحجز'); }
}
function csv() {
  // الفاصلة العليا تمنع Excel من تنفيذ نص يبدأ بـ = أو + كمعادلة
  const c = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
  const rows = [['رقم الحجز', 'التاريخ', 'اليوم', 'من', 'إلى', 'المعمل', 'الاسم', 'الجهة', 'الهاتف', 'العدد', 'الغرض', 'الأدوات'], ...bookings.map(b => [b.id.slice(0, 6).toUpperCase(), b.date, DAYS[dow(b.date)], hourTxt(b.from), hourTxt(b.to), b.labName, b.name, b.org, b.phone, b.count, b.purpose, b.tools.join('، ')])];
  download(`bookings-${today()}.csv`, '\ufeff' + rows.map(r => r.map(c).join(',')).join('\r\n'), 'text/csv');
}
function loginForm() {
  openDlg('دخول الإدارة', `<form class="dform" novalidate>${online ? '<label>البريد الإلكتروني<input name="email" type="email" dir="ltr" autocomplete="username"></label>' : ''}<label>كلمة المرور<input name="pass" type="password" dir="ltr" autocomplete="current-password"></label><p class="err" role="alert"></p><button class="btn">دخول</button></form>`);
  const f = $('dlgBody').firstElementChild, err = f.querySelector('.err');
  f.onsubmit = async e => {
    e.preventDefault();
    if (!online) { if (f.pass.value === 'admin123') { dlg.close(); setAdmin(true); } else err.textContent = 'كلمة المرور غير صحيحة.'; return; }
    const b = f.querySelector('.btn'); b.disabled = true; err.textContent = '';
    try {
      const {user} = await FB.signInWithEmailAndPassword(auth, f.email.value.trim(), f.pass.value);
      if ((await FB.getDoc(FB.doc(db, 'admins', user.uid))).exists()) dlg.close();
      else { await FB.signOut(auth); err.textContent = 'هذا الحساب ليس ضمن المسؤولين.'; }
    } catch (x) { console.error(x); err.textContent = x.code === 'auth/network-request-failed' ? 'تعذّر الاتصال. تحقق من الإنترنت.' : 'البريد أو كلمة المرور غير صحيحة.'; }
    b.disabled = false;
  };
}

/* ---------- الأحداث ---------- */
const ACTS = {
  login: loginForm, close: () => dlg.close(), csv,
  logout: () => online ? FB.signOut(auth) : setAdmin(false),
  export: () => { download('content.js', '// محتوى الموقع. عدّله من لوحة الإدارة داخل الموقع، وليس يدويًا.\nwindow.SITE_CONTENT = ' + JSON.stringify(data, null, 2) + ';\n', 'text/javascript'); toast('ارفع ملف content.js إلى GitHub بدل الملف القديم'); },
  editHours: () => fieldsForm('تعديل نص أوقات الزيارة', [F('hours', 'أوقات الزيارة', {area: 1, req: 1})], data.lab, v => { const n = structuredClone(data); n.lab.hours = v.hours; return save(n); }),
  editSocial: () => fieldsForm('روابط التواصل', [F('x', 'منصة إكس', {url: 1}), F('instagram', 'إنستغرام', {url: 1}), F('youtube', 'يوتيوب', {url: 1})], data.social, v => save({...structuredClone(data), social: v})),
};
document.addEventListener('click', e => {
  const t = e.target.closest('button,a'); if (!t) return;
  const d = t.dataset;
  if (t.closest('#nav')) { $('nav').classList.remove('open'); $('burger').setAttribute('aria-expanded', 'false'); }
  if (d.act) ACTS[d.act]();
  else if (d.add) editItem(d.add);
  else if (d.edit) { e.preventDefault(); editItem(d.edit, d.id); }
  else if (d.del) { e.preventDefault(); deleteItem(d.del, d.id); }
  else if ('cat' in d) { cat = d.cat; render(); $('catChips').querySelector(`[data-cat="${cat}"]`).focus(); }
  else if (d.want) { wanted.has(d.want) ? wanted.delete(d.want) : wanted.add(d.want); const inList = t.closest('#toolList'); renderTools(); if (inList) $('toolList').querySelector(`[data-want="${d.want}"]`)?.focus(); }
  else if (d.folder) { folderId = +d.folder; renderVideos(); }
  else if (d.play) playVideo(d.play);
  else if (d.day) { activeDay = d.day; renderWeek(); }
  else if (d.h) pickHour(d.d, +d.h);
  else if (d.cancel) cancelBooking(d.cancel);
});
$('burger').onclick = () => $('burger').setAttribute('aria-expanded', $('nav').classList.toggle('open'));
$('toolSearch').oninput = renderTools;
const moveWeek = n => { week += n; sel = null; activeDay = null; $('formErr').textContent = ''; online ? watchSlots() : renderWeek(); };
$('weekPrev').onclick = () => moveWeek(-1);
$('weekNext').onclick = () => moveWeek(1);
$('labChoices').onchange = e => { labId = e.target.value; sel = null; renderWeek(); };
$('fFrom').onchange = e => { sel.from = +e.target.value; if (sel.to <= sel.from) sel.to = sel.from + 1; for (let h = sel.from; h < sel.to; h++) if (!isFree(sel.date, h)) { sel.to = h; break; } renderWeek(); };
$('fTo').onchange = e => { sel.to = +e.target.value; renderWeek(); };
$('bookForm').onsubmit = submitBooking;
$('year').textContent = muscat().getUTCFullYear();

/* ---------- التشغيل ---------- */
if (online) {
  const app = FB.initializeApp(cfg);
  db = FB.getFirestore(app); auth = FB.getAuth(app);
  if (cfg.emulator) { FB.connectFirestoreEmulator(db, '127.0.0.1', 8080); FB.connectAuthEmulator(auth, 'http://127.0.0.1:9099', {disableWarnings: true}); }
  FB.onSnapshot(FB.doc(db, 'site', 'content'), s => { if (s.exists()) { data = s.data(); render(); } }, console.error);
  FB.onAuthStateChanged(auth, async u => {
    let ok = false;
    if (u) try { ok = (await FB.getDoc(FB.doc(db, 'admins', u.uid))).exists(); } catch (e) { console.error(e); }
    if (ok !== isAdmin) setAdmin(ok);
  });
  watchSlots();
} else {
  showNotice('الحجز الإلكتروني لم يُفعَّل بعد. يمكنك استعراض الجدول، وسيتاح حفظ الحجز قريبًا.');
  $('bookBtn').disabled = true;
}
setAdmin(false);
})();
