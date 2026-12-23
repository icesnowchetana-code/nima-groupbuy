export const firebaseConfig={
  "apiKey": "AIzaSyBLDtzgF-xRoIAoEN2MKjKnYxOSVOyEdRo",
  "authDomain": "nima-groupbuy-7ff85.firebaseapp.com",
  "projectId": "nima-groupbuy-7ff85",
  "storageBucket": "nima-groupbuy-7ff85.firebasestorage.app",
  "messagingSenderId": "144742235969",
  "appId": "1:144742235969:web:f9e8a68883eca2bd9e6bc0"
};
export const SDK='https://www.gstatic.com/firebasejs/10.14.1/';
export const CATS=['線上團購','二手物交流','版媽手作好食','蔬果豆漿專區'];
export const CATIMG={'線上團購':'cat-groupbuy.webp','二手物交流':'cat-secondhand.webp','版媽手作好食':'cat-homemade.webp','蔬果豆漿專區':'cat-veggie.webp'};
export const SHIPS=['基地取貨','Curve 取貨','妮媽家取貨','全家店到店','郵局寄送'];
export const MAILS=['全家店到店','郵局寄送'];   // 要寄送的：先轉帳，運費另計
export const FEES={'全家店到店':60};      // 固定運費；郵局看重量，由版媽在後台填
export const FEE_RANGE={'郵局寄送':'$70–100'};
// 運費：取貨是 0；郵局還沒填金額時回傳 null。版媽填的金額只對當時的寄送方式有效
export const feeOf=(ship,st)=>!MAILS.includes(ship)?0:(st&&st.feeShip===ship&&typeof st.fee==='number')?st.fee:(FEES[ship]??null);
export const PAYS=['取貨付現','轉帳匯款'];
export const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const money=n=>'$'+Number(n||0).toLocaleString('en-US');
