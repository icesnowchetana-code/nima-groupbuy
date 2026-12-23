// 妮媽剁手團：客人下單頁
import { firebaseConfig, SDK, CATS, CATIMG, SHIPS, MAILS, FEES, FEE_RANGE, feeOf, PAYS, esc, money } from './config.js?v=20261223';

const { initializeApp } = await import(SDK + 'firebase-app.js');
const { getAuth, signInAnonymously, onAuthStateChanged } = await import(SDK + 'firebase-auth.js');
const { getFirestore, collection, doc, getDoc, getDocs, onSnapshot, query, where, orderBy,
        increment, serverTimestamp, writeBatch, setDoc } = await import(SDK + 'firebase-firestore.js');

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);

const S = {
  view: 'order', cat: CATS[0], cart: {}, detail: null, done: '', err: '', busy: false,
  mode: 'loading',            // loading | line | guest | needLogin
  me: { name: '', lineUserId: '' }, uid: null,
  products: [], orders: [], cust: { ship: SHIPS[0], pay: PAYS[0] }, status: {}, imgs: {}
};

const prod = sku => S.products.find(p => p.sku === sku);
const isMail = v => MAILS.includes(v);
const MAILTO = { '全家店到店': '取件門市、收件人姓名和手機', '郵局寄送': '收件人姓名、手機和地址' };
// 已經取消的選項（例如以前存的宅配、LINE Pay）改回預設；要寄送的一律先轉帳
function fixCust() {
  if (!SHIPS.includes(S.cust.ship)) S.cust.ship = SHIPS[0];
  if (!PAYS.includes(S.cust.pay)) S.cust.pay = PAYS[0];
  if (isMail(S.cust.ship)) S.cust.pay = '轉帳匯款';
}
const closed = p => !!(p.arrived || p.off);
const myDue = () => S.orders.reduce((t, o) => { const p = prod(o.sku); return t + (p ? p.price * o.qty : 0); }, 0);
const cartTotal = () => Object.entries(S.cart).reduce((s, [k, q]) => { const p = prod(k); return s + (p ? p.price * q : 0); }, 0);

const face = p => p.thumb
  ? `<img class="thumb" src="${esc(p.thumb)}" alt="${esc(p.name)}">`
  : `<div class="tile">${esc(p.sku)}</div>`;
const stepper = p => p.arrived
  ? '<span class="pill off">已到貨，停止收單</span>'
  : `<span class="step"><button type="button" data-act="dec" data-sku="${esc(p.sku)}" aria-label="減少 ${esc(p.name)}">−</button><span>${S.cart[p.sku] || 0}</span><button type="button" data-act="inc" data-sku="${esc(p.sku)}" aria-label="增加 ${esc(p.name)}">＋</button></span>`;
const seg = (act, v, cur, dis) => `<button type="button" data-act="${act}" data-v="${esc(v)}" aria-pressed="${cur === v}"${dis ? ' disabled' : ''}>${esc(v)}</button>`;

// 「你是誰」只在登入狀態改變時重畫，避免打字到一半被清掉
function renderWho() {
  const w = $('who');
  if (S.mode === 'loading') { w.innerHTML = '<p class="hint">連線中…</p>'; return; }
  if (S.mode === 'line') { w.innerHTML = `<div class="who"><span>LINE 名字</span><b>${esc(S.me.name)}</b></div>`; return; }
  if (S.mode === 'needLogin') {
    w.innerHTML = '<p class="hint">請先用 LINE 登入，才能下單和查訂單。</p><button type="button" class="btn solid" data-act="login">用 LINE 登入</button>';
    return;
  }
  w.innerHTML = `<label class="field"><span>你的名字（請填 LINE 上的名字，妮媽才認得出來）</span>
    <input type="text" id="guestName" maxlength="40" autocomplete="nickname" value="${esc(S.me.name)}"></label>`;
}

function renderOrder() {
  $('cats').innerHTML = CATS.map(c => `<button type="button" data-act="cat" data-v="${esc(c)}" aria-pressed="${c === S.cat}"><img src="img/${CATIMG[c]}" alt="">${esc(c)}</button>`).join('');
  const shown = S.products.filter(p => !p.off && p.cat === S.cat);
  $('catHint').textContent = shown.length ? '' : '這一區目前沒有商品。';
  $('prods').innerHTML = shown.map(p => `<div class="card prod">
      <button type="button" class="open" data-act="open" data-sku="${esc(p.sku)}" aria-label="看 ${esc(p.name)} 的圖片和解說">${face(p)}</button><div>
      <div class="pname">${esc(p.name)}</div>
      <div class="pmeta">${esc(p.spec)}${p.deadline ? ` <span class="pill wait">${esc(p.deadline)}</span>` : ''}</div>
      <button type="button" class="link" data-act="open" data-sku="${esc(p.sku)}">看圖片和解說</button>
      <div class="row"><span class="price">${money(p.price)}</span>${stepper(p)}</div></div></div>`).join('');

  const t = cartTotal();
  $('cartTotal').textContent = money(t);
  $('send').disabled = t === 0 || S.busy;
  $('send').textContent = S.busy ? '送出中…' : '送出訂單';

  const c = S.cust, mail = isMail(c.ship);
  $('opts').innerHTML = `<div class="pmeta">取貨方式</div><div class="seg">${SHIPS.map(v => seg('ship', v, c.ship)).join('')}</div>
    <div class="pmeta">付款方式</div><div class="seg">${PAYS.map(v => seg('pay', v, c.pay, mail && v !== '轉帳匯款')).join('')}</div>
    ${mail ? `<div class="note">${esc(c.ship)}要先轉帳，運費 ${FEES[c.ship] ? money(FEES[c.ship]) + '。' : FEE_RANGE[c.ship] + '，看重量。請等妮媽確認運費，「我的訂單」顯示總額後再轉帳。'}${MAILTO[c.ship]}請私訊妮媽。</div>` : c.pay === '轉帳匯款' ? '<div class="note">匯款後請私訊妮媽帳號末五碼，方便對帳。</div>' : ''}`;

  $('doneMsg').innerHTML = (S.err ? `<div class="err">${esc(S.err)}</div>` : '') + (S.done ? `<div class="done">${esc(S.done)}</div>` : '');

  if (!S.orders.length) { $('mine').innerHTML = '<p class="hint" style="margin:0">還沒有訂單。在上面選數量，再按「送出訂單」。</p>'; return; }
  const st = S.status || {}, fee = feeOf(c.ship, st);
  $('mine').innerHTML = `<ul class="lines">${S.orders.map(o => { const p = prod(o.sku);
      return `<li><span><b>${esc(p ? p.name : o.sku)}</b><br><span class="pmeta">${esc(p ? p.spec : '')} × ${o.qty}</span></span>
      <span style="text-align:right"><span class="price">${money(p ? p.price * o.qty : 0)}</span><br>${p && p.arrived ? '<span class="pill ok">已到貨</span>' : '<span class="pill wait">等到貨</span>'}</span></li>`; }).join('')}</ul>
    ${isMail(c.ship) ? `<div class="sum"><span>商品</span><span>${money(myDue())}</span></div>
    <div class="sum"><span>運費</span><span>${fee === null ? FEE_RANGE[c.ship] + '，待妮媽確認' : money(fee)}</span></div>` : ''}
    <div class="sum"><span>應付${fee === null ? '（還沒加運費）' : ''}</span><span>${money(myDue() + (fee || 0))}</span></div>
    <div class="row" style="justify-content:flex-start"><span class="pill off">${esc(c.ship)}</span><span class="pill off">${esc(c.pay)}</span>${st.paid ? '<span class="pill ok">已付款</span>' : '<span class="pill wait">未付款</span>'}${st.picked ? '<span class="pill ok">已取貨</span>' : '<span class="pill off">未取貨</span>'}</div>
    <p class="hint">下單後要改數量或取消，請私訊妮媽。</p>`;
}

function renderDetail() {
  const p = prod(S.detail); if (!p) { $('det').innerHTML = ''; return; }
  const imgs = S.imgs[p.sku] || (p.thumb ? [p.thumb] : []);
  $('det').innerHTML = `<div class="row" style="justify-content:flex-start;margin:14px 0"><button type="button" class="btn ghost" data-act="back">← 回商品列表</button></div>
    ${imgs.length ? `<div class="gal">${imgs.map((s, i) => `<img src="${esc(s)}" alt="${esc(p.name)} 圖 ${i + 1}">`).join('')}</div>${imgs.length > 1 ? '<p class="hint" style="margin-top:6px">左右滑可以看下一張。</p>' : ''}` : ''}
    <h2 style="margin-top:14px">${esc(p.name)}</h2>
    <div class="pmeta">${esc(p.sku)}・${esc(p.spec)}${p.deadline ? ` <span class="pill wait">${esc(p.deadline)}</span>` : ''}</div>
    <div class="card" style="margin-top:12px"><div class="row" style="margin-top:0"><span class="total">${money(p.price)}</span>${stepper(p)}</div></div>
    ${p.raw ? '<h2>商品介紹</h2><div class="card"><pre class="desc"></pre></div>' : ''}
    <div class="row" style="justify-content:flex-start;margin-top:16px"><button type="button" class="btn" data-act="back">選好了，回去送出訂單</button></div>`;
  const d = $('det').querySelector('pre.desc'); if (d) d.textContent = p.raw;
}

function render() {
  $('order').hidden = S.view !== 'order';
  $('detail').hidden = S.view !== 'detail';
  renderOrder(); renderDetail();
}

async function loadImages(sku) {
  if (S.imgs[sku]) return;
  try {
    const snap = await getDocs(query(collection(db, 'products', sku, 'images'), orderBy('n')));
    const list = snap.docs.map(d => d.data().src).filter(Boolean);
    if (list.length) { S.imgs[sku] = list; if (S.detail === sku) renderDetail(); }
  } catch (e) { /* 沒有大圖就用縮圖 */ }
}

async function saveCust() {
  if (!S.uid || !S.me.name) return;
  try {
    await setDoc(doc(db, 'customers', S.uid), {
      name: S.me.name, lineUserId: S.me.lineUserId || '', ship: S.cust.ship, pay: S.cust.pay, updatedAt: serverTimestamp()
    });
  } catch (e) { S.err = '取貨與付款方式沒有存成功，請再選一次。'; render(); }
}

async function send() {
  S.err = ''; S.done = '';
  const name = (S.me.name || '').trim();
  if (S.mode === 'needLogin') { S.err = '請先用 LINE 登入。'; return render(); }
  if (!name) { S.err = '請先在「你是誰」填上名字。'; return render(); }
  if (!S.uid) { S.err = '還在連線，請稍等幾秒再按一次。'; return render(); }
  const items = Object.entries(S.cart).filter(([k, q]) => q > 0 && prod(k) && !closed(prod(k)));
  if (!items.length) { S.err = '選的商品已經停止收單了。'; S.cart = {}; return render(); }
  S.busy = true; render();
  try {
    const b = writeBatch(db);
    for (const [sku, q] of items) {
      b.set(doc(db, 'orders', S.uid + '_' + sku),
        { uid: S.uid, sku, name, lineUserId: S.me.lineUserId || '', qty: increment(q), updatedAt: serverTimestamp() },
        { merge: true });
    }
    b.set(doc(db, 'customers', S.uid),
      { name, lineUserId: S.me.lineUserId || '', ship: S.cust.ship, pay: S.cust.pay, updatedAt: serverTimestamp() });
    await b.commit();
    const n = items.reduce((s, [, q]) => s + q, 0);
    S.cart = {}; S.done = `訂單送出了，共 ${n} 件。到「我的訂單」可以看到。`;
  } catch (e) {
    S.err = '訂單沒有送出成功，請再試一次。如果一直失敗，請截圖私訊妮媽。';
    console.error(e);
  }
  S.busy = false; render();
}

document.addEventListener('click', e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act, k = b.dataset.sku;
  if (a === 'cat') S.cat = b.dataset.v;
  if (a === 'open') { S.detail = k; S.view = 'detail'; window.scrollTo(0, 0); loadImages(k); }
  if (a === 'back') { S.view = 'order'; window.scrollTo(0, 0); }
  if (a === 'inc') { S.cart[k] = Math.min(99, (S.cart[k] || 0) + 1); S.done = ''; S.err = ''; }
  if (a === 'dec') { S.cart[k] = Math.max(0, (S.cart[k] || 0) - 1); if (!S.cart[k]) delete S.cart[k]; }
  if (a === 'ship' || a === 'pay') { S.cust[a] = b.dataset.v; fixCust(); saveCust(); }
  if (a === 'login') { try { window.liff.login({ redirectUri: location.href }); } catch (err) { S.err = 'LINE 登入打不開，請從 LINE 裡點連結進來。'; } }
  if (a === 'send') return send();
  render();
});
document.addEventListener('input', e => {
  if (e.target.id !== 'guestName') return;
  S.me.name = e.target.value.trim();
  try { localStorage.setItem('nima_name', S.me.name); } catch (err) { /* 存不了也沒關係 */ }
});

// 商品不用登入就能看
onSnapshot(collection(db, 'products'), snap => {
  S.products = snap.docs.map(d => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
  for (const k of Object.keys(S.cart)) { const p = prod(k); if (!p || closed(p)) delete S.cart[k]; }
  render();
}, err => { S.err = '商品讀取失敗，請重新整理。'; render(); });

onAuthStateChanged(auth, u => {
  if (!u) return;
  S.uid = u.uid;
  onSnapshot(query(collection(db, 'orders'), where('uid', '==', u.uid)), snap => {
    S.orders = snap.docs.map(d => d.data()); render();
  }, () => {});
  onSnapshot(doc(db, 'customers', u.uid), d => {
    if (d.exists()) { const c = d.data(); S.cust.ship = c.ship || S.cust.ship; S.cust.pay = c.pay || S.cust.pay; fixCust(); render(); }
  }, () => {});
  onSnapshot(doc(db, 'status', u.uid), d => { S.status = d.exists() ? d.data() : {}; render(); }, () => {});
});

async function boot() {
  render();
  let liffId = '';
  try { const s = await getDoc(doc(db, 'settings', 'public')); if (s.exists()) liffId = s.data().liffId || ''; } catch (e) { /* 沒設定就用訪客模式 */ }
  if (liffId && window.liff) {
    try {
      await window.liff.init({ liffId });
      if (window.liff.isLoggedIn()) {
        const p = await window.liff.getProfile();
        S.me = { name: p.displayName || '', lineUserId: p.userId || '' };
        S.mode = 'line';
      } else S.mode = 'needLogin';
    } catch (e) { S.mode = 'guest'; }
  } else S.mode = 'guest';
  if (S.mode === 'guest') { try { S.me.name = localStorage.getItem('nima_name') || ''; } catch (e) { /* 忽略 */ } }
  renderWho(); render();
  try { await signInAnonymously(auth); } catch (e) { S.err = '連線失敗，請重新整理頁面。'; render(); }
}
boot();
