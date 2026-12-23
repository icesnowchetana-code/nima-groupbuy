// 妮媽剁手團：版媽後台
import { firebaseConfig, SDK, CATS, SHIPS, MAILS, FEE_RANGE, feeOf, esc, money } from './config.js?v=20261223';
import { SEED } from './seed.js?v=20261223';

const { initializeApp } = await import(SDK + 'firebase-app.js');
const { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } = await import(SDK + 'firebase-auth.js');
const { getFirestore, collection, doc, getDoc, onSnapshot, setDoc, updateDoc, deleteDoc, getDocs, runTransaction,
        serverTimestamp } = await import(SDK + 'firebase-firestore.js');

// 用獨立名稱的 app，登入狀態不會跟客人頁的匿名登入互相蓋掉
const app = initializeApp(firebaseConfig, 'admin');
const auth = getAuth(app);
const db = getFirestore(app);
const $ = id => document.getElementById(id);

const S = { user: null, denied: false, ready: false, products: [], orders: [], cust: {}, status: {}, ship: '全部', copy: '', edit: null };
let unsub = [];

const prod = sku => S.products.find(p => p.sku === sku);
const nameOf = uid => (S.cust[uid] && S.cust[uid].name) || (S.orders.find(o => o.uid === uid) || {}).name || '（沒有名字）';
const linesOf = uid => S.orders.filter(o => o.uid === uid);
const goodsOf = uid => linesOf(uid).reduce((t, o) => { const p = prod(o.sku); return t + (p ? p.price * o.qty : 0); }, 0);
const shipOf = uid => (S.cust[uid] && S.cust[uid].ship) || SHIPS[0];
const feeFor = uid => feeOf(shipOf(uid), S.status[uid]);
const dueOf = uid => goodsOf(uid) + (feeFor(uid) || 0);
const payOf = uid => (S.cust[uid] && S.cust[uid].pay) || '取貨付現';
const face = p => p.thumb ? `<img class="thumb" src="${esc(p.thumb)}" alt="">` : `<div class="tile">${esc(p.sku)}</div>`;
const msg = (id, text, bad) => { $(id).innerHTML = text ? `<div class="${bad ? 'err' : 'done'}">${esc(text)}</div>` : ''; };

function renderGate() {
  $('acct').innerHTML = S.user ? `<span class="pmeta">${esc(S.user.email)}</span> <button type="button" class="btn mini" data-act="logout">登出</button>` : '';
  $('panel').hidden = !(S.user && S.ready && !S.denied);
  const g = $('gate');
  g.hidden = !$('panel').hidden;
  if (!S.user) g.innerHTML = '<p>這是妮媽剁手團的後台，請用版媽的 Google 帳號登入。</p><button type="button" class="btn solid" data-act="login">用 Google 登入</button><div id="gateMsg"></div>';
  else if (S.denied) g.innerHTML = `<p class="err">${esc(S.user.email)} 沒有後台權限。</p><button type="button" class="btn" data-act="logout">換一個帳號</button>`;
  else g.innerHTML = '<p class="hint">讀取資料中…</p>';
}

function render() {
  renderGate();
  if ($('panel').hidden) return;
  const uids = [...new Set(S.orders.map(o => o.uid))];
  const total = uids.reduce((s, u) => s + dueOf(u), 0);
  const got = uids.filter(u => (S.status[u] || {}).paid).reduce((s, u) => s + dueOf(u), 0);
  // 以前選過、現在已取消的取貨方式也要列出來，才不會漏人
  const ships = [...new Set([...SHIPS, ...uids.map(shipOf)])];
  const noFee = uids.filter(u => feeFor(u) === null).length;
  $('kpis').innerHTML = `<div class="kpi"><b>${uids.length}</b><span>下單人數</span></div>
    <div class="kpi"><b>${money(total)}</b><span>應收${noFee ? `（${noFee} 人運費未填）` : ''}</span></div>
    <div class="kpi"><b>${money(got)}</b><span>已收</span></div>
    <div class="kpi" style="grid-column:1/-1"><span>取貨方式</span><b style="font-size:18px">${ships.map(v => esc(v) + ' ' + uids.filter(u => shipOf(u) === v).length + ' 人').join('・')}</b></div>`;

  const withOrders = S.products.filter(p => !p.off || S.orders.some(o => o.sku === p.sku));
  $('tally').innerHTML = withOrders.length ? withOrders.map(p => {
    const os = S.orders.filter(o => o.sku === p.sku), q = os.reduce((s, o) => s + o.qty, 0);
    return `<div class="card"><div class="prod">${face(p)}<div><div class="pname">${esc(p.name)}</div>
        <div class="pmeta">${esc(p.sku)}・${esc(p.spec)}・${os.length} 人訂 ${p.arrived ? '<span class="pill ok">已到貨</span>' : ''}</div></div></div>
      <div class="row"><span>要叫 <span class="qty">${q}</span> ${esc(p.unit || '')}</span><span>
        ${q ? `<button type="button" class="btn mini" data-act="copy" data-sku="${esc(p.sku)}">複製名單</button>` : ''}
        <button type="button" class="btn mini" data-act="arrive" data-sku="${esc(p.sku)}">${p.arrived ? '取消到貨' : '標記到貨'}</button></span></div>
      ${q ? `<div class="names">${os.map(o => esc(nameOf(o.uid)) + ' ×' + o.qty).join('、')}</div>` : ''}</div>`;
  }).join('') : '<p class="hint">還沒有商品。到下面「上架新商品」新增，或在「設定」匯入示範商品。</p>';
  $('copyBox').innerHTML = S.copy ? `<label class="field"><span>已複製。沒貼成功的話，從這裡全選複製：</span><textarea readonly style="min-height:90px">${esc(S.copy)}</textarea></label>` : '';

  $('shipFilter').innerHTML = ['全部', ...ships].map(v => `<button type="button" data-act="filter" data-v="${esc(v)}" aria-pressed="${S.ship === v}">${esc(v)}</button>`).join('');
  const shown = uids.filter(u => S.ship === '全部' || shipOf(u) === S.ship).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'zh-Hant'));
  // 重畫時保留還沒按儲存的運費
  const typing = document.activeElement?.dataset?.fee, typed = {};
  document.querySelectorAll('[data-fee]').forEach(i => { if (i.value !== i.defaultValue) typed[i.dataset.fee] = i.value; });
  $('people').innerHTML = shown.length ? shown.map(u => { const st = S.status[u] || {};
    return `<div class="card"><div class="person"><b>${esc(nameOf(u))}</b><span class="price">應付 ${money(dueOf(u))}</span></div>
      <div class="pmeta">${esc(shipOf(u))}・${esc(payOf(u))}</div>
      <ul class="lines">${linesOf(u).map(o => { const p = prod(o.sku);
        return `<li><span>${esc(p ? p.name : o.sku)} × ${o.qty}</span><span>${p && p.arrived ? '<span class="pill ok">已到貨</span>' : '<span class="pill wait">等到貨</span>'}
          <button type="button" class="btn mini danger" data-act="delOrder" data-id="${esc(o.uid + '_' + o.sku)}" data-label="${esc(nameOf(u) + ' 的 ' + (p ? p.name : o.sku))}">刪</button></span></li>`; }).join('')}</ul>
      ${MAILS.includes(shipOf(u)) ? `<div class="row"><span>商品 ${money(goodsOf(u))}・運費${feeFor(u) === null ? `待填（${FEE_RANGE[shipOf(u)]}）` : ' ' + money(feeFor(u))}</span>
        <span style="display:flex;gap:8px"><input type="number" min="0" max="9999" inputmode="numeric" data-fee="${esc(u)}" value="${feeFor(u) ?? ''}" aria-label="${esc(nameOf(u))} 的運費" style="width:100px"><button type="button" class="btn mini" data-act="saveFee" data-uid="${esc(u)}">存運費</button></span></div>` : ''}
      <div class="checks"><label><input type="checkbox" data-act="paid" data-uid="${esc(u)}"${st.paid ? ' checked' : ''}>已付款</label>
      <label><input type="checkbox" data-act="picked" data-uid="${esc(u)}"${st.picked ? ' checked' : ''}>已取貨</label></div></div>`;
  }).join('') : '<p class="hint">這個分類目前沒有訂單。</p>';

  document.querySelectorAll('[data-fee]').forEach(i => {
    if (i.dataset.fee in typed) i.value = typed[i.dataset.fee];
    if (i.dataset.fee === typing) i.focus();
  });

  $('plist').innerHTML = S.products.length ? S.products.map(p => `<div class="card"><div class="prod">${face(p)}<div>
      <div class="pname">${esc(p.name)}</div>
      <div class="pmeta">${esc(p.sku)}・${money(p.price)}・${esc(p.cat)} ${p.off ? '<span class="pill off">已下架</span>' : '<span class="pill ok">上架中</span>'}</div></div></div>
    <div class="row" style="justify-content:flex-start">
      <button type="button" class="btn mini" data-act="edit" data-sku="${esc(p.sku)}">修改</button>
      <button type="button" class="btn mini" data-act="off" data-sku="${esc(p.sku)}">${p.off ? '重新上架' : '下架'}</button>
      <button type="button" class="btn mini danger" data-act="delProd" data-sku="${esc(p.sku)}">刪除商品</button></div></div>`).join('')
    : '<p class="hint">還沒有商品。</p>';
}

function listen() {
  unsub.forEach(f => f()); unsub = [];
  S.denied = false; S.ready = false;
  const fail = e => { if (e.code === 'permission-denied') { S.denied = true; render(); } };
  unsub.push(onSnapshot(collection(db, 'orders'), s => { S.orders = s.docs.map(d => d.data()); S.ready = true; render(); }, fail));
  unsub.push(onSnapshot(collection(db, 'products'), s => {
    S.products = s.docs.map(d => d.data()).sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)); render(); }, fail));
  unsub.push(onSnapshot(collection(db, 'customers'), s => { S.cust = {}; s.docs.forEach(d => S.cust[d.id] = d.data()); render(); }, fail));
  unsub.push(onSnapshot(collection(db, 'status'), s => { S.status = {}; s.docs.forEach(d => S.status[d.id] = d.data()); render(); }, fail));
  getDoc(doc(db, 'settings', 'public')).then(d => { if (d.exists()) $('fLiff').value = d.data().liffId || ''; }).catch(() => {});
}

// 把照片縮小成可以直接存進資料庫的大小
function shrink(file, max, q) {
  return new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('圖片讀不出來')); };
    img.src = url;
  });
}

function parseRaw() {
  const t = $('fRaw').value;
  const sku = t.match(/([A-Z]{1,3}-?[A-Z]{0,3}\d{1,4})/);
  const price = t.match(/\$\s*(\d{2,6})/) || t.match(/(\d{2,6})\s*元/);
  const dl = t.match(/(\d{1,2}\/\d{1,2})\s*日?\s*結單/) || t.match(/^\s*(\d{1,2}\/\d{1,2})\s*$/m);
  if (price && !$('fPrice').value) $('fPrice').value = price[1];
  if (dl && !$('fDeadline').value) $('fDeadline').value = dl[1] + (/結單/.test(dl[0]) ? ' 結單' : '');
  if (!$('fName').value) {
    const first = (t.split('\n').find(l => l.trim()) || '').replace(sku ? sku[1] : '', '');
    $('fName').value = first.replace(/[^\u4e00-\u9fff\u3400-\u4dbfA-Za-z0-9－\-×x ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  }
  msg('formMsg', '已先填入抓得到的欄位，請逐一核對，特別是品名和價格。');
}

// 編號依台灣日期自動產生：月日-當天第幾項，例如 1223-01
// 訂單用過的編號也算進去，刪掉的商品編號不會被拿來重用
function nextSku() {
  const d = new Date(Date.now() + 8 * 3600e3), day = d.toISOString().slice(5, 10).replace('-', '');
  const used = [...S.products, ...S.orders].map(x => (String(x.sku).match(new RegExp(`^${day}-(\\d+)$`)) || [])[1]).filter(Boolean).map(Number);
  return [day, Math.max(0, ...used) + 1];
}
const FORM = { fRaw: 'raw', fPrice: 'price', fName: 'name', fSpec: 'spec', fUnit: 'unit', fCat: 'cat', fDeadline: 'deadline' };
function resetForm() {
  S.edit = null;
  ['fRaw', 'fPrice', 'fName', 'fSpec', 'fDeadline'].forEach(id => $(id).value = ''); $('fFiles').value = '';
  $('formHead').textContent = '上架新商品'; $('addBtn').textContent = '上架'; $('cancelBtn').hidden = true; msg('formMsg', '');
}
function startEdit(sku) {
  const p = prod(sku); if (!p) return;
  resetForm(); S.edit = sku;
  for (const [id, key] of Object.entries(FORM)) $(id).value = p[key] ?? '';
  $('formHead').textContent = `修改 ${sku}`; $('addBtn').textContent = '儲存修改'; $('cancelBtn').hidden = false;
  msg('formMsg', '沒有選新圖片的話，會保留原本的圖片。');
  $('formHead').scrollIntoView();
}

async function addProduct() {
  const name = $('fName').value.trim(), price = Number($('fPrice').value), edit = S.edit;
  if (!name) return msg('formMsg', '請填品名。', true);
  if (!Number.isFinite(price) || price <= 0) return msg('formMsg', '請填正確的價格。', true);
  const files = [...$('fFiles').files].slice(0, 4);
  $('addBtn').disabled = true;   // 避免連按兩下變成兩項商品
  msg('formMsg', edit ? '儲存中，請稍等…' : '上架中，請稍等…');
  try {
    let thumb = '', full = [];
    if (files.length) {
      thumb = await shrink(files[0], 640, 0.72);
      for (const f of files) full.push(await shrink(f, 1100, 0.78));
      if (full.some(s => s.length > 950000)) return msg('formMsg', '有一張圖太大，請換小一點的圖。', true);
    }
    const data = {
      name, price, spec: $('fSpec').value.trim(), unit: $('fUnit').value.trim() || '份', cat: $('fCat').value,
      deadline: $('fDeadline').value.trim(), raw: $('fRaw').value
    };
    let sku = edit;
    if (edit) {
      await updateDoc(doc(db, 'products', edit), files.length ? { ...data, thumb } : data);
    } else {
      // 兩個人同時上架時，編號被用掉就往下跳一號
      sku = await runTransaction(db, async tx => {
        let [day, n] = nextSku(), id;
        for (;; n++) { id = `${day}-${String(n).padStart(2, '0')}`; if (!(await tx.get(doc(db, 'products', id))).exists()) break; }
        tx.set(doc(db, 'products', id), { sku: id, ...data, thumb, off: false, arrived: false, createdAt: serverTimestamp() });
        return id;
      });
    }
    if (files.length || !edit) {
      const old = await getDocs(collection(db, 'products', sku, 'images'));
      for (const d of old.docs) await deleteDoc(d.ref);
      for (let i = 0; i < full.length; i++) await setDoc(doc(db, 'products', sku, 'images', String(i)), { n: i, src: full[i] });
    }
    resetForm();
    msg('formMsg', edit ? `${sku} ${name} 改好了。` : `${sku} ${name} 上架了。`);
  } catch (e) { console.error(e); msg('formMsg', (edit ? '儲存失敗：' : '上架失敗：') + (e.message || e), true); }
  finally { $('addBtn').disabled = false; }
}

async function seed() {
  if (!confirm('要匯入「招財開運組」和「百香果」兩樣示範商品嗎？同編號的商品會被蓋掉。')) return;
  try {
    for (const p of SEED) {
      const { images, ...rest } = p;
      await setDoc(doc(db, 'products', p.sku), { ...rest, off: false, arrived: false, createdAt: serverTimestamp() });
      for (let i = 0; i < images.length; i++) await setDoc(doc(db, 'products', p.sku, 'images', String(i)), { n: i, src: images[i] });
    }
    msg('setMsg', '兩樣示範商品匯入了。');
  } catch (e) { msg('setMsg', '匯入失敗：' + (e.message || e), true); }
}

async function copyNames(sku) {
  const p = prod(sku), os = S.orders.filter(o => o.sku === sku);
  S.copy = `【到貨通知】${p.sku} ${p.name} 到貨囉！\n` + os.map(o => `@${nameOf(o.uid)} ×${o.qty}`).join('\n') + '\n請到「我的訂單」確認，再來取貨喔。';
  try { await navigator.clipboard.writeText(S.copy); } catch (e) { /* 複製失敗就讓版媽從文字框複製 */ }
  render();
}

document.addEventListener('click', async e => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act, k = b.dataset.sku;
  try {
    if (a === 'login') { await signInWithPopup(auth, new GoogleAuthProvider()); return; }
    if (a === 'logout') { await signOut(auth); return; }
    if (a === 'filter') { S.ship = b.dataset.v; return render(); }
    if (a === 'parse') return parseRaw();
    if (a === 'add') return addProduct();
    if (a === 'seed') return seed();
    if (a === 'edit') return startEdit(k);
    if (a === 'cancelEdit') return resetForm();
    if (a === 'saveFee') {
      const uid = b.dataset.uid, v = b.parentElement.querySelector('[data-fee]').value.trim(), fee = Number(v);
      if (!v || !Number.isInteger(fee) || fee < 0 || fee > 9999) return alert('運費請填 0 到 9999 的整數。');
      document.activeElement?.blur();
      return await setDoc(doc(db, 'status', uid), { fee, feeShip: shipOf(uid), updatedAt: serverTimestamp() }, { merge: true });
    }
    if (a === 'copy') return copyNames(k);
    if (a === 'arrive') return updateDoc(doc(db, 'products', k), { arrived: !prod(k).arrived });
    if (a === 'off') return updateDoc(doc(db, 'products', k), { off: !prod(k).off });
    if (a === 'saveSet') { await setDoc(doc(db, 'settings', 'public'), { liffId: $('fLiff').value.trim() }, { merge: true }); return msg('setMsg', '設定存好了。'); }
    if (a === 'delOrder') { if (confirm(`確定刪除「${b.dataset.label}」這筆訂單嗎？刪了不能復原。`)) await deleteDoc(doc(db, 'orders', b.dataset.id)); return; }
    if (a === 'delProd') {
      const n = S.orders.filter(o => o.sku === k).length;
      if (n) return alert(`這項商品還有 ${n} 筆訂單，不能刪。先按「下架」就不會再出現在下單頁。`);
      if (!confirm(`確定刪除商品 ${k} 嗎？刪了不能復原。`)) return;
      const imgs = await getDocs(collection(db, 'products', k, 'images'));
      for (const d of imgs.docs) await deleteDoc(d.ref);
      await deleteDoc(doc(db, 'products', k));
    }
  } catch (err) {
    console.error(err);
    const m = $('gateMsg'); if (a === 'login' && m) m.innerHTML = '<div class="err">登入沒有成功，請再試一次。如果視窗被擋，請允許這個網站開啟彈出視窗。</div>';
    else alert('操作沒有成功：' + (err.message || err));
  }
});
document.addEventListener('change', async e => {
  const t = e.target, a = t.dataset.act;
  if (a !== 'paid' && a !== 'picked') return;
  try { await setDoc(doc(db, 'status', t.dataset.uid), { [a]: t.checked, updatedAt: serverTimestamp() }, { merge: true }); }
  catch (err) { t.checked = !t.checked; alert('沒有存成功，請再按一次。'); }
});

$('fCat').innerHTML = CATS.map(c => `<option>${esc(c)}</option>`).join('');
onAuthStateChanged(auth, u => {
  S.user = u; S.denied = false; S.ready = false;
  unsub.forEach(f => f()); unsub = [];
  if (u) listen();
  render();
});
render();
