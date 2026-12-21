// ---------------------------------------------------------------------------
// CETAK POS: struk thermal (58 / 80 mm), invoice A5, laporan harian, dan
// laporan keuangan. Semua dicetak lewat jendela baru yang langsung memanggil
// print(); pengguna tinggal memilih printer thermal atau "Simpan sebagai PDF".
//
// Jendela dibuka SEBELUM ada await di pemanggilnya, supaya tidak diblokir
// popup blocker -- sama seperti js/resep.js.
// ---------------------------------------------------------------------------
import { CONFIG } from './config.js';

export const METHOD_LABEL = { tunai: 'Tunai', qris: 'QRIS', transfer: 'Transfer', debit: 'Kartu Debit', bpjs: 'BPJS', asuransi: 'Asuransi' };

export function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export function rp(n) {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '-' : '') + 'Rp ' + Math.abs(v).toLocaleString('id-ID');
}
function num(n) { return (Math.round(Number(n) || 0)).toLocaleString('id-ID'); }
function qtyStr(q) { const v = Number(q) || 0; return Number.isInteger(v) ? String(v) : v.toLocaleString('id-ID'); }
function dt(iso) {
  const d = iso ? new Date(iso) : new Date();
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' +
    d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}
function tgl(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr + (String(dateStr).length === 10 ? 'T00:00:00' : ''));
  return isNaN(d) ? dateStr : d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

export function openPrintWindow() {
  const w = window.open('', '_blank');
  if (w) w.document.write('<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Menyiapkan cetakan...</title></head><body style="font-family:sans-serif;padding:40px;color:#1c3980">Menyiapkan cetakan...</body></html>');
  return w;
}

function writeAndPrint(w, html) {
  if (!w) { alert('Jendela cetak diblokir browser. Izinkan pop-up untuk myprima.id lalu coba lagi.'); return; }
  w.document.open();
  w.document.write(html);
  w.document.close();
  const go = () => { try { w.focus(); w.print(); } catch (e) {} };
  // Tunggu logo termuat supaya tidak tercetak kosong.
  if (w.document.readyState === 'complete') setTimeout(go, 350); else w.onload = () => setTimeout(go, 200);
}

function saleCustomer(sale) {
  return sale.customer_name || sale.patient_name || 'Umum';
}

// ---- Struk thermal ----------------------------------------------------------
export function thermalHtml(sale, opts = {}) {
  const width = opts.width === '58' ? 58 : 80;
  const inner = width === 58 ? 48 : 72;
  const items = sale.pos_sale_items || [];
  const pays = sale.pos_payments || [];
  const rows = items.map(i => `
    <div class="it">${esc(i.name)}${i.with_service ? ' <span class="s">(+ tindakan)</span>' : ''}</div>
    <div class="row"><span>${qtyStr(i.qty)} x ${num(i.price)}</span><span>${num(Number(i.qty) * Number(i.price))}</span></div>
    ${Number(i.discount) > 0 ? `<div class="row s"><span>&nbsp;&nbsp;Diskon</span><span>-${num(i.discount)}</span></div>` : ''}`).join('');
  const lineDisc = items.reduce((a, i) => a + Number(i.discount || 0), 0);
  const notaDisc = Number(sale.discount || 0) - lineDisc;
  const payRows = pays.map(p => `<div class="row"><span>${esc(METHOD_LABEL[p.method] || p.method)}${p.insurer ? ' ' + esc(p.insurer) : ''}</span><span>${num(p.amount)}</span></div>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Struk ${esc(sale.sale_no)}</title>
  <style>
    @page { size: ${width}mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Courier New', ui-monospace, monospace; font-size: ${width === 58 ? 10.5 : 12}px; color: #000; }
    .w { width: ${inner}mm; margin: 0 auto; padding: 3mm 0 6mm; }
    .c { text-align: center; } .b { font-weight: 700; } .s { font-size: .88em; }
    .hr { border-top: 1px dashed #000; margin: 4px 0; }
    .row { display: flex; justify-content: space-between; gap: 6px; }
    .it { margin-top: 3px; word-break: break-word; }
    .big { font-size: 1.2em; font-weight: 700; }
    .void { border: 2px solid #000; text-align: center; font-weight: 700; padding: 2px; margin: 4px 0; }
    @media screen { body { background: #eee; } .w { background: #fff; padding: 4mm; margin: 10px auto; } }
  </style></head><body><div class="w">
    <div class="c b" style="font-size:1.15em">${esc(CONFIG.APP_NAME)}</div>
    <div class="c s">${esc(CONFIG.CLINIC_ADDRESS)}</div>
    <div class="c s">WA ${esc(CONFIG.CLINIC_WHATSAPP_DISPLAY)}</div>
    <div class="hr"></div>
    <div class="row"><span>No</span><span>${esc(sale.sale_no)}</span></div>
    <div class="row"><span>Tgl</span><span>${esc(dt(sale.created_at))}</span></div>
    <div class="row"><span>Kasir</span><span>${esc(sale.cashier_name || '-')}</span></div>
    <div class="row"><span>Pasien</span><span>${esc(saleCustomer(sale))}</span></div>
    ${sale.doctor_name ? `<div class="row"><span>Dokter</span><span>${esc(sale.doctor_name)}</span></div>` : ''}
    ${sale.status === 'void' ? '<div class="void">DIBATALKAN</div>' : ''}
    <div class="hr"></div>
    ${rows}
    <div class="hr"></div>
    <div class="row"><span>Subtotal</span><span>${num(sale.gross)}</span></div>
    ${notaDisc > 0 ? `<div class="row"><span>Diskon</span><span>-${num(notaDisc)}</span></div>` : ''}
    <div class="row big"><span>TOTAL</span><span>${num(sale.total)}</span></div>
    <div class="hr"></div>
    ${payRows}
    ${Number(sale.change_amount) > 0 ? `<div class="row b"><span>Kembali</span><span>${num(sale.change_amount)}</span></div>` : ''}
    <div class="hr"></div>
    <div class="c s">Terima kasih, semoga lekas sehat.</div>
    <div class="c s">Barang yang sudah dibeli tidak dapat ditukar.</div>
  </div></body></html>`;
}

// ---- Invoice A5 -------------------------------------------------------------
export function invoiceA5Html(sale) {
  const items = sale.pos_sale_items || [];
  const pays = sale.pos_payments || [];
  const lineDisc = items.reduce((a, i) => a + Number(i.discount || 0), 0);
  const notaDisc = Number(sale.discount || 0) - lineDisc;
  const origin = (window.location && window.location.origin) || '';
  const rows = items.map((i, n) => `<tr>
      <td class="n">${n + 1}</td>
      <td>${esc(i.name)}${i.with_service ? '<div class="sub">termasuk tindakan dokter</div>' : ''}</td>
      <td class="r">${qtyStr(i.qty)} ${esc(i.unit || '')}</td>
      <td class="r">${num(i.price)}</td>
      <td class="r">${Number(i.discount) > 0 ? '-' + num(i.discount) : ''}</td>
      <td class="r">${num(i.line_total)}</td></tr>`).join('');
  const covered = pays.filter(p => p.method === 'bpjs' || p.method === 'asuransi');
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Invoice ${esc(sale.sale_no)}</title>
  <style>
    @page { size: A5 portrait; margin: 10mm; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: 'Plus Jakarta Sans', Inter, Arial, sans-serif; font-size: 10.5px; color: #12203a; }
    .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f4c9e; padding-bottom: 8px; }
    .head img { height: 42px; }
    .clinic { font-weight: 800; font-size: 13px; color: #0f4c9e; }
    .muted { color: #5b6b85; }
    h1 { margin: 0; font-size: 20px; letter-spacing: 2px; color: #0f4c9e; text-align: right; }
    .meta { display: flex; justify-content: space-between; margin: 10px 0; gap: 12px; }
    .meta div { line-height: 1.55; }
    table { width: 100%; border-collapse: collapse; margin-top: 4px; }
    th { background: #eaf2fd; color: #0f4c9e; text-align: left; font-size: 9.5px; text-transform: uppercase; padding: 5px 6px; }
    td { padding: 5px 6px; border-bottom: 1px solid #e5e9f0; vertical-align: top; }
    .r { text-align: right; white-space: nowrap; } .n { width: 18px; color: #8593a8; }
    .sub { font-size: 9px; color: #5b6b85; }
    .tot { margin-left: auto; width: 55%; margin-top: 8px; }
    .tot div { display: flex; justify-content: space-between; padding: 2px 0; }
    .tot .g { font-size: 13px; font-weight: 800; border-top: 1.5px solid #12203a; margin-top: 3px; padding-top: 5px; }
    .stamp { display: inline-block; border: 2px solid #1f9d63; color: #1f9d63; font-weight: 800; padding: 3px 10px; border-radius: 6px; transform: rotate(-6deg); letter-spacing: 2px; }
    .stamp.void { border-color: #c22f1e; color: #c22f1e; }
    .foot { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 18px; }
    .sign { text-align: center; width: 140px; } .sign .line { margin-top: 42px; border-top: 1px solid #12203a; padding-top: 3px; }
    .print { position: fixed; top: 10px; right: 10px; padding: 8px 14px; background: #0f4c9e; color: #fff; border: 0; border-radius: 8px; cursor: pointer; }
    @media print { .print { display: none; } }
    @media screen { body { padding: 52px 16px 16px; max-width: 148mm; margin: 0 auto; } }
  </style></head><body>
    <button class="print" onclick="window.print()">Cetak / PDF</button>
    <div class="head">
      <div style="display:flex;gap:10px;align-items:center">
        <img src="${origin}/assets/logos/klinik-prima-logo.png" alt="">
        <div><div class="clinic">${esc(CONFIG.APP_NAME)}</div>
        <div class="muted">${esc(CONFIG.CLINIC_ADDRESS)}</div>
        <div class="muted">WA ${esc(CONFIG.CLINIC_WHATSAPP_DISPLAY)} &middot; ${esc(CONFIG.DOMAIN)}</div></div>
      </div>
      <div><h1>INVOICE</h1><div class="muted" style="text-align:right">${esc(sale.sale_no)}</div></div>
    </div>
    <div class="meta">
      <div><div class="muted">Ditagihkan kepada</div><b>${esc(saleCustomer(sale))}</b>
        ${sale.customer_phone ? `<div>${esc(sale.customer_phone)}</div>` : ''}
        ${sale.doctor_name ? `<div class="muted">Dokter: ${esc(sale.doctor_name)}</div>` : ''}</div>
      <div style="text-align:right"><div class="muted">Tanggal</div><b>${esc(dt(sale.created_at))}</b>
        <div class="muted">Kasir: ${esc(sale.cashier_name || '-')}</div></div>
    </div>
    <table><thead><tr><th></th><th>Deskripsi</th><th class="r">Qty</th><th class="r">Harga</th><th class="r">Diskon</th><th class="r">Jumlah</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <div class="tot">
      <div><span>Subtotal</span><span>${rp(Number(sale.gross) - lineDisc)}</span></div>
      ${notaDisc > 0 ? `<div><span>Diskon</span><span>-${rp(notaDisc)}</span></div>` : ''}
      <div class="g"><span>Total</span><span>${rp(sale.total)}</span></div>
      ${pays.map(p => `<div class="muted"><span>${esc(METHOD_LABEL[p.method] || p.method)}${p.insurer ? ' (' + esc(p.insurer) + ')' : ''}${p.reference ? ' &middot; ' + esc(p.reference) : ''}</span><span>${rp(p.amount)}</span></div>`).join('')}
      ${Number(sale.change_amount) > 0 ? `<div class="muted"><span>Kembali</span><span>${rp(sale.change_amount)}</span></div>` : ''}
    </div>
    ${covered.length ? `<p class="muted" style="margin-top:8px">Sebagian tagihan ditanggung ${covered.map(p => esc(METHOD_LABEL[p.method]) + (p.insurer ? ' ' + esc(p.insurer) : '')).join(', ')} sebesar ${rp(covered.reduce((a, p) => a + Number(p.amount), 0))}.</p>` : ''}
    ${sale.notes ? `<p class="muted">Catatan: ${esc(sale.notes)}</p>` : ''}
    <div class="foot">
      <div>${sale.status === 'void' ? '<span class="stamp void">DIBATALKAN</span>' : '<span class="stamp">LUNAS</span>'}</div>
      <div class="sign"><div class="muted">Hormat kami,</div><div class="line">${esc(sale.cashier_name || 'Kasir')}</div></div>
    </div>
  </body></html>`;
}

export function printSale(w, sale, kind, width) {
  writeAndPrint(w, kind === 'a5' ? invoiceA5Html(sale) : thermalHtml(sale, { width }));
}

// ---- Laporan harian ---------------------------------------------------------
export function dailyHtml(date, s, opts = {}) {
  const width = opts.width;
  const thermal = width === '58' || width === '80';
  const line = (a, b, cls = '') => `<div class="row ${cls}"><span>${a}</span><span>${b}</span></div>`;
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Laporan Harian ${esc(date)}</title>
  <style>
    @page { ${thermal ? `size: ${width}mm auto; margin: 0;` : 'size: A4 portrait; margin: 14mm;'} }
    body { margin: 0; font-family: ${thermal ? "'Courier New', monospace" : "'Plus Jakarta Sans', Arial, sans-serif"}; font-size: ${thermal ? (width === '58' ? 10.5 : 12) : 12}px; color: #000; }
    .w { ${thermal ? `width: ${width === '58' ? 48 : 72}mm; margin: 0 auto; padding: 3mm 0 6mm;` : 'max-width: 170mm; margin: 0 auto;'} }
    .c { text-align: center; } .b { font-weight: 700; }
    h2 { margin: 10px 0 4px; font-size: 1.05em; border-bottom: 1px ${thermal ? 'dashed' : 'solid'} #000; padding-bottom: 2px; }
    .row { display: flex; justify-content: space-between; gap: 8px; padding: 1px 0; }
    .big { font-size: 1.2em; font-weight: 700; }
  </style></head><body><div class="w">
    <div class="c b" style="font-size:1.15em">${esc(CONFIG.APP_NAME)}</div>
    <div class="c b">LAPORAN KASIR HARIAN</div>
    <div class="c">${esc(tgl(date))}</div>
    <h2>Ringkasan</h2>
    ${line('Jumlah transaksi', s.count)}
    ${s.voidCount ? line('Dibatalkan', s.voidCount + ' (' + rp(s.voidTotal) + ')') : ''}
    ${line('Penjualan kotor', rp(s.gross))}
    ${line('Diskon', '-' + rp(s.discount))}
    ${line('PENJUALAN BERSIH', rp(s.total), 'big')}
    <h2>Per metode bayar</h2>
    ${s.byMethod.map(m => line(esc(METHOD_LABEL[m.method] || m.method), rp(m.amount))).join('') || line('-', '')}
    <h2>Per kategori</h2>
    ${s.byKind.map(k => line(esc(k.label), rp(k.amount))).join('') || line('-', '')}
    <h2>Kas tunai di laci</h2>
    ${line('Tunai diterima (setelah kembalian)', rp(s.cashIn))}
    ${line('Pengeluaran tunai', '-' + rp(s.cashOut))}
    ${line('Setor ke bank', '-' + rp(s.deposit))}
    ${line('SEHARUSNYA DI LACI', rp(s.cashIn - s.cashOut - s.deposit), 'big')}
    <h2>Per kasir</h2>
    ${s.byCashier.map(c => line(esc(c.name) + ' (' + c.count + ')', rp(c.amount))).join('') || line('-', '')}
    <h2>Barang/jasa terlaris</h2>
    ${s.topItems.slice(0, thermal ? 10 : 20).map(i => line(esc(i.name) + ' x' + qtyStr(i.qty), rp(i.amount))).join('') || line('-', '')}
    ${s.expenses.length ? `<h2>Pengeluaran</h2>${s.expenses.map(e => line(esc(e.description || e.account_name || e.kind), rp(e.amount))).join('')}` : ''}
    <div class="c" style="margin-top:12px">Dicetak ${esc(dt())}</div>
    ${thermal ? '' : '<div style="display:flex;justify-content:space-between;margin-top:40px"><div class="c" style="width:45%">Kasir<br><br><br><br>(..................)</div><div class="c" style="width:45%">Diperiksa<br><br><br><br>(..................)</div></div>'}
  </div></body></html>`;
}
export function printDaily(w, date, summary, width) { writeAndPrint(w, dailyHtml(date, summary, { width })); }

// ---- Laporan keuangan -------------------------------------------------------
export function financeHtml(title, period, sections) {
  const body = sections.map(sec => `
    <h2>${esc(sec.title)}</h2>
    <table>${sec.rows.map(r => `<tr class="${r.cls || ''}"><td>${esc(r.label)}</td><td class="r">${r.value == null ? '' : rp(r.value)}</td></tr>`).join('')}</table>`).join('');
  return `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${esc(title)}</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    body { font-family: 'Plus Jakarta Sans', Arial, sans-serif; font-size: 12px; color: #12203a; margin: 0; }
    h1 { font-size: 17px; margin: 0; } h2 { font-size: 13px; margin: 16px 0 4px; color: #0f4c9e; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 4px 6px; border-bottom: 1px solid #eef1f5; } .r { text-align: right; white-space: nowrap; }
    .t td { font-weight: 800; border-top: 1.5px solid #12203a; border-bottom: 0; }
    .i td:first-child { padding-left: 18px; }
    .print { position: fixed; top: 10px; right: 10px; padding: 8px 14px; background: #0f4c9e; color: #fff; border: 0; border-radius: 8px; }
    @media print { .print { display: none; } }
  </style></head><body>
    <button class="print" onclick="window.print()">Cetak / PDF</button>
    <div style="text-align:center;margin-bottom:10px"><div style="font-weight:800">${esc(CONFIG.APP_NAME)}</div><h1>${esc(title)}</h1><div style="color:#5b6b85">${esc(period)}</div></div>
    ${body}
    <p style="color:#8593a8;margin-top:20px">Disusun otomatis dari jurnal MedConnect POS, ${esc(dt())}.</p>
  </body></html>`;
}
export function printFinance(w, title, period, sections) { writeAndPrint(w, financeHtml(title, period, sections)); }
