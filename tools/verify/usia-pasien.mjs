// Daftar pasien dengan usia saja: tanggal lahir dihitung, ditandai perkiraan,
// dan tidak pernah dipakai seolah-olah tanggal pasti.
function mk(){const m=new Map();return{getItem:k=>(m.has(k)?m.get(k):null),setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),clear:()=>m.clear()};}
global.localStorage=mk(); global.sessionStorage=mk();
let kirim=[], kolomAda=false;
global.fetch=async(url,o={})=>{
  if(!o.method) return {ok:true,status:200,json:async()=>[]};
  const b=JSON.parse(o.body||'{}'); kirim.push({url,method:o.method,b});
  const baris=Array.isArray(b)?b[0]:b;
  if(/patients/.test(url)&&!kolomAda&&'birth_date_estimated' in baris) return {ok:false,status:400,json:async()=>({message:"Could not find the 'birth_date_estimated' column of 'patients' in the schema cache"})};
  return {ok:true,status:200,json:async()=>[{id:'srv_1',...baris}]};
};
global.window={innerWidth:1400,localStorage,sessionStorage,location:{origin:'https://myprima.id',hash:'',href:'x',pathname:'/'},addEventListener(){},removeEventListener(){},dispatchEvent(){},setTimeout,__showToast(){},__rerender(){}};
global.document={getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},appendChild(){},setAttribute(){}}),body:{appendChild(){}},addEventListener(){},images:[],head:{appendChild(){}}};

const { CONFIG } = await import('../../js/config.js');
CONFIG.DEMO_MODE = true;
const { store } = await import('../../js/store.js');
const { tanggalDariUsia, usiaDariTanggal, teksUsia, usiaForm, usiaKini } = await import('../../js/usia.js');
window.__store = store;
let fails=0;
const ok=(n,r)=>{if(!r)fails++;console.log(`  ${r?'✅':'❌'} ${n}`);};

console.log('\n=== (1) MENGHITUNG TANGGAL ===');
const kini=new Date(2026,11,22);
ok('30 tahun → 1 Januari 1996', tanggalDariUsia(30,'',kini)==='1996-01-01');
ok('8 bulan → 1 April 2026', tanggalDariUsia('','8',kini)==='2026-04-01');
ok('18 bulan → 1 Juni 2025', tanggalDariUsia('','18',kini)==='2025-06-01');
ok('0 tahun tanpa bulan, kosong, dan ngawur → tidak dihitung', ['0','','abc','121','-3'].every(x=>tanggalDariUsia(x,'',kini)===''));
let salah=0;
for (const hari of [new Date(2026,0,1),new Date(2026,1,28),new Date(2026,6,31),new Date(2026,11,31)])
  for (let th=0;th<=120;th++) for (const bln of ['',0,5,11]) {
    const t=tanggalDariUsia(th,bln,hari); if(!t) continue;
    const u=usiaDariTanggal(t,hari); if(u.th!==th||(bln!==''&&th>0&&u.bln!==''&&u.bln!==bln)) salah++;
  }
ok('umur yang tampil selalu sama dengan yang diketik', salah===0);
ok('teks usia', teksUsia('1996-01-01',kini)==='30 tahun' && teksUsia('2026-04-01',kini)==='8 bulan');

ok('usia di samping tanggal: tahun dan bulan, bayi dalam hari', usiaKini('1990-05-17',kini)==='36 tahun 7 bulan'&&usiaKini('1990-12-22',kini)==='36 tahun'&&usiaKini('1990-12-23',kini)==='35 tahun 11 bulan'&&usiaKini('2026-12-12',kini)==='10 hari'&&usiaKini('2026-11-22',kini)==='1 bulan');
ok('tahun setengah diketik kosong, tanggal depan ditandai', usiaKini('0199-05-17',kini)===''&&usiaKini('',kini)===''&&usiaKini('2027-01-01',kini)==='Belum lahir?');

console.log('\n=== (1b) SAPAAN WA ===');
const { sapaWa, hrefWaBisnis } = await import('../../js/wa.js');
ok('tombol menunggu nomor lengkap', ['0812','081234','','abc',null].every(phone=>!sapaWa.siap({phone}))&&['081234567890','+62 812-3456-7890','81234567890','6591234567'].every(phone=>sapaWa.siap({phone})));
ok('Android: WhatsApp Business ke nomor pasien', hrefWaBisnis('Halo','Linux; Android 14','081234567890').startsWith('intent://send?phone=6281234567890&text=Halo#Intent;scheme=whatsapp;package=com.whatsapp.w4b;'));
const pesan=f=>decodeURIComponent(sapaWa.href(f).split('text=')[1]);
ok('dewasa disapa namanya, anak lewat orang tuanya', pesan({full_name:'Budi',phone:'081234567890',birth_date:'1990-01-01'}).startsWith('Halo Bapak/Ibu Budi.')&&pesan({full_name:'Ani',phone:'081234567890',birth_date:(new Date().getFullYear()-5)+'-01-01'}).startsWith('Halo Bapak/Ibu, orang tua/wali dari Ani.'));

console.log('\n=== (2) FORMULIR ===');
const f={full_name:'X',birth_date:''};
usiaForm.ganti(f,true); usiaForm.isi(f,'30','');
ok('mengetik usia mengisi tanggal dan tandanya', /-01-01$/.test(f.birth_date)&&f.birth_date_estimated===true);
usiaForm.ganti(f,false);
ok('pindah ke Tanggal tidak menjadikan perkiraan sebagai tanggal pasti', f.birth_date===''&&!f.birth_date_estimated);
usiaForm.ganti(f,true);
ok('kembali ke Usia memulihkan usianya', /-01-01$/.test(f.birth_date)&&f.birth_date_estimated===true);
const g={birth_date:'1990-05-17',birth_date_estimated:false}; usiaForm.ganti(g,true);
ok('membuka tab Usia tidak menghapus tanggal pasti', g.birth_date==='1990-05-17'&&!g.birth_date_estimated);

console.log('\n=== (3) PASIEN GANDA ===');
const th=new Date().getFullYear();
const daftar=(d)=>store.createPatientByStaff(d,{});
const A={full_name:'Siti Uji',birth_date:(th-30)+'-01-01',birth_date_estimated:true,gender:'Perempuan'};
const r1=await daftar(A); ok('pasien pertama tersimpan dengan tanda', r1.success&&r1.patient.birth_date_estimated===true);
const r2=await daftar(A); ok('senama & usia sama: diperingatkan, bukan ditolak', !r2.success&&r2.needConfirm&&!r2.duplicate);
ok('setelah dikonfirmasi boleh disimpan', (await daftar({...A,confirmSameName:true})).success);
ok('tanggal pasti vs perkiraan berdekatan: diperingatkan', (await daftar({...A,birth_date:(th-28)+'-06-10',birth_date_estimated:false})).needConfirm===true);
ok('usia terpaut jauh: dianggap orang lain', store.patientDuplicateError({...A,birth_date:(th-60)+'-01-01'})===null);
ok('nomor HP sama tetap ditolak', store.data.patients.length>0 && (store.data.patients.find(p=>p.id===r1.patient.id).phone='0811223344', store.patientDuplicateError({...A,phone:'0811223344'}).duplicate===true));
ok('dua tanggal PASTI yang sama tetap ditolak', store.patientDuplicateError({full_name:'Budi Santoso',birth_date:'1981-03-15'}).duplicate===true);
ok('saran tidak mengaku tanggal lahirnya sama', store.findSimilarPatients(A).every(m=>!/tgl lahir sama/.test(m.match_reason)));

console.log('\n=== (4) MENGUBAH DATA ===');
const id=r1.patient.id, P=()=>store.getPatient(id);
store.updatePatientProfile(id,{birth_date:P().birth_date,address:'Jl. A'});
ok('tanggal sama dari form surat: tanda tetap', P().birth_date_estimated===true);
store.updatePatientProfile(id,{birth_date:'1996-07-09'});
ok('tanggal baru: tanda hilang', P().birth_date_estimated===false);

console.log('\n=== (4b) SURAT & RESEP ===');
const S=await import('../../js/skd.js'); const R=await import('../../js/resep.js');
sessionStorage.setItem('medconnect_profile',JSON.stringify(store.data.doctors[0]));
let html=''; const jendela={document:{open(){html='';},write:x=>{html+=x;},close(){},images:[]},focus(){},print(){},close(){},addEventListener(){},setTimeout(){}};
window.open=()=>{html='';return jendela;};
const pid='p_1', lahirAsli=store.getPatient(pid).birth_date;
const cetak=async()=>{html='';await S.issueSKD({patientId:pid,type:'sehat'});return html;};
const rxId=(store.data.prescriptions.find(r=>r.patient_id===pid)||{}).id;
const cetakRx=async()=>{html='';await R.printResepById(rxId);return html;};
store.updatePatientProfile(pid,{birth_date:(th-45)+'-01-01',birth_date_estimated:true});
let h=await cetak(); ok('surat: umur perkiraan, tanpa tanggal karangan', /&plusmn; 45 tahun \(perkiraan\)/.test(h)&&!/>Tanggal Lahir</.test(h));
h=await cetakRx(); ok('resep: umur perkiraan', !!rxId&&/&plusmn; 45 tahun \(perkiraan\)/.test(h));
store.updatePatientProfile(pid,{birth_date:lahirAsli});
h=await cetak(); ok('surat: tanggal pasti tetap tercetak', />Tanggal Lahir</.test(h)&&!/perkiraan/.test(h));
h=await cetakRx(); ok('resep lama ikut tanggal asli yang baru diisi', /Tgl\. Lahir/.test(h)&&!/perkiraan/.test(h));

console.log('\n=== (5) SERVER BELUM PUNYA KOLOMNYA ===');
CONFIG.DEMO_MODE=false; kirim=[];
const s1=await daftar({full_name:'Tanpa Kolom',birth_date:(th-40)+'-01-01',birth_date_estimated:true});
const ins=kirim.filter(k=>/patients/.test(k.url)&&k.method==='POST');
ok('pasien tetap tersimpan', s1.success&&ins.length===2);
ok('tanggalnya ikut, jejak pendaftar tidak ikut hilang', ins[1].b[0].birth_date===(th-40)+'-01-01'&&'registered_via' in ins[1].b[0]);
kirim=[]; store.data.patients.push({id:'x1',full_name:'Y',birth_date:null});
store.updatePatientProfile('x1',{birth_date:(th-9)+'-01-01',birth_date_estimated:true,address:'Baru'});
await new Promise(r=>setTimeout(r,30));
ok('perubahan profil diulang tanpa tanda', kirim.length===2&&kirim[1].b.address==='Baru'&&!('birth_date_estimated' in kirim[1].b));
store.data.patients=[{id:'a'}]; ok('formulir tahu kolomnya belum siap', store.usiaPerkiraanSiap()===false);
kolomAda=true; kirim=[];
await daftar({full_name:'Dengan Kolom',birth_date:(th-40)+'-01-01',birth_date_estimated:true});
ok('setelah kolom ada, tandanya terkirim', kirim.filter(k=>/patients/.test(k.url)&&k.method==='POST').length===1&&kirim.at(-1).b[0].birth_date_estimated===true);

console.log(fails?`\n${fails} GAGAL`:'\nSEMUA LULUS'); process.exit(fails?1:0);
