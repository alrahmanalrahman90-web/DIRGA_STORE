// Penyambung Supabase. Tanpa config.js yang terisi, file ini tidak melakukan apa-apa.
(function(){
const cfg=window.DZ_CONFIG||{};
if(!window.supabase||!cfg.supabaseUrl||cfg.supabaseUrl.startsWith('ISI_'))return;
const sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseKey);
db.p=[];db.o=[];db.pay={};

const fromRow=r=>({id:r.id,t:r.type,pf:r.platform,n:r.name,h:r.price,s:r.stock,d:r.description||'',imgs:r.images||[],sp:r.speed,dn:r.duration,du:r.unit,j:r.variants||'',k:r.rules||'',sold:r.sold||0,active:r.active});
const toRow=p=>({type:p.t,platform:p.pf||null,name:p.n,price:+p.h||0,stock:+p.s||0,description:p.d||'',images:p.imgs||[],speed:p.sp||'Cepat',duration:+p.dn||30,unit:p.du||'Menit',variants:p.t=='panel'?(p.j||''):'',rules:p.k||''});

async function up(bucket,dataUrl){
  const blob=await (await fetch(dataUrl)).blob();
  const ext=(blob.type.split('/')[1]||'jpg').replace('jpeg','jpg');
  const path=crypto.randomUUID()+'.'+ext;
  const {error}=await sb.storage.from(bucket).upload(path,blob,{contentType:blob.type});
  if(error)throw error;
  return bucket=='foto'?sb.storage.from(bucket).getPublicUrl(path).data.publicUrl:path;
}
async function upAll(f){const l=f.imgs||(f.dataset.img?[f.dataset.img]:[]);const out=[];for(const d of l)out.push(await up('foto',d));return out}

async function isAdmin(){
  const {data}=await sb.auth.getUser();
  if(!data?.user)return false;
  const {data:r}=await sb.from('admin_users').select('user_id').eq('user_id',data.user.id).maybeSingle();
  return !!r;
}

async function loadMyOrders(){
  const mine=JSON.parse(localStorage.dz_my||'[]'),out=[];
  for(const m of mine){
    const {data}=await sb.rpc('get_order',{p_token:m.token});
    if(data)out.push({code:data.code,item:data.item,nama:data.buyer,total:data.total,m:data.method,st:data.status,time:data.created_at,token:m.token});
  }
  db.o=out;
}

async function loadOrdersAdmin(){
  const {data,error}=await sb.from('orders').select('*').order('created_at',{ascending:false});
  if(error||!data)return;
  const paths=data.flatMap(r=>[r.proof,r.photo]).filter(Boolean);
  const map={};
  for(const path of [...new Set(paths)]){
    const {data:sg,error:e1}=await sb.storage.from('bukti').createSignedUrl(path,3600);
    if(sg?.signedUrl){map[path]=sg.signedUrl;continue}
    const {data:blob,error:e2}=await sb.storage.from('bukti').download(path);
    if(blob){map[path]=URL.createObjectURL(blob);continue}
    toast('Bukti gagal dimuat: '+((e2||e1)?.message||'tidak diketahui'));
  }
  db.o=data.map(r=>({id:r.id,code:r.code,pid:r.product_id,item:r.item,nama:r.buyer,wa:r.wa,qty:r.qty,total:r.total,target:r.target,note:r.note,m:r.method,st:r.status,foto:r.photo?map[r.photo]:null,bukti:map[r.proof],proofPath:r.proof,photoPath:r.photo,time:new Date(r.created_at).toLocaleString('id-ID')}));
}

async function loadShop(){
  const {data:ps,error}=await sb.from('products').select('*').order('created_at',{ascending:false});
  if(error){toast('Gagal memuat produk');return}
  const list=ps.map(fromRow);
  db.p=admin?list:list.filter(p=>p.active);
  const {data:st}=await sb.from('settings').select('data').eq('id',1).maybeSingle();
  if(st)db.pay=st.data||{};
  if(admin)await loadOrdersAdmin();else await loadMyOrders();
  draw();
}

sold=p=>p.sold||0;

save=async()=>{
  if(!admin)return false;
  try{
    if(db.pay.bg&&db.pay.bg.startsWith('data:'))db.pay.bg=await up('foto',db.pay.bg);
    if(db.pay.QRIS&&db.pay.QRIS.startsWith('data:'))db.pay.QRIS=await up('foto',db.pay.QRIS);
    const {error}=await sb.from('settings').update({data:db.pay}).eq('id',1);
    if(error){toast('Gagal simpan: '+error.message);return false}
    return true;
  }catch(e){toast('Gagal simpan: '+(e.message||e));return false}
};

addP=async e=>{
  e.preventDefault();
  const o=Object.fromEntries(new FormData(e.target));
  try{
    const imgs=await upAll(e.target);
    const row=toRow({t:o.t,pf:o.t=='panel'?o.pf:null,n:o.n,h:o.h,s:1,d:o.d,imgs,sp:o.sp,dn:o.dn,du:o.du,j:o.j,k:o.k});
    const {error}=await sb.from('products').insert(row);
    if(error)return toast('Gagal: '+error.message);
    toast('Produk ditambahkan');
    await loadShop();
  }catch(err){toast('Gagal: '+(err.message||err))}
};

saveP=async e=>{
  e.preventDefault();
  const o=Object.fromEntries(new FormData(e.target));
  const old=db.p.find(x=>x.id==eid);
  try{
    const hasNew=e.target.imgs||e.target.dataset.img;
    const imgs=hasNew?await upAll(e.target):old.imgs;
    const row=toRow({t:old.t,pf:old.pf,n:o.n,h:o.h,d:o.d,imgs,sp:o.sp,dn:o.dn,du:o.du,j:o.j,k:o.k,s:o.s!=null?o.s:old.s});
    const {error}=await sb.from('products').update(row).eq('id',eid);
    if(error)return toast('Gagal: '+error.message);
    toast('Produk diperbarui');
    go('admin');
    await loadShop();
  }catch(err){toast('Gagal: '+(err.message||err))}
};

delP=async(b,id)=>{
  if(!b.dataset.ok){b.dataset.ok=1;b.textContent='Yakin hapus?';return}
  const {error}=await sb.from('products').delete().eq('id',id);
  if(error)return toast('Gagal: '+error.message);
  await loadShop();
  go('admin');
};

confirmPay=async()=>{
  if(!cart.bukti)return toast('Masukkan bukti pembayaran dulu');
  toast('Mengirim pesanan...');
  try{
    const proof=await up('bukti',cart.bukti);
    const photo=cart.foto?await up('bukti',cart.foto):null;
    const {data,error}=await sb.rpc('create_order',{p_product:cart.pid,p_buyer:cart.nama,p_wa:cart.wa,p_qty:+cart.qty||1,p_premium:sel.jenis>1,p_target:cart.target||'',p_note:cart.note||'',p_method:method,p_proof:proof,p_photo:photo,p_variant:sel.v||''});
    if(error)throw error;
    const mine=JSON.parse(localStorage.dz_my||'[]');
    mine.unshift({code:data.code,token:data.token});
    localStorage.dz_my=JSON.stringify(mine);
    await loadShop();
    go('pes');
    toast('Pesanan terkirim. Kode: '+data.code);
    const waMsg=`Halo admin DZ STORE, saya ${cart.nama} sudah memesan ${cart.item} (jumlah ${cart.qty}), total Rp ${Number(cart.total).toLocaleString('id-ID')}. Kode pesanan: ${data.code}. Mohon segera dikonfirmasi. 🛒`;
    location.href='https://wa.me/62895626715554?text='+encodeURIComponent(waMsg);
  }catch(err){toast('Gagal mengirim: '+(err.message||err))}
};

setSt=async x=>{
  if(!admin)return toast('Masuk admin dulu');
  const o=db.o[oid];
  const id=o&&await realId(o);
  if(!id)return toast('Pesanan tidak ditemukan di database');
  const {error}=await sb.from('orders').update({status:x}).eq('id',id);
  if(error)return toast(error.message);
  o.st=x;draw();toast('Status diubah');
};

login=async e=>{
  e.preventDefault();
  const o=Object.fromEntries(new FormData(e.target));
  const {error}=await sb.auth.signInWithPassword({email:o.a,password:o.k});
  if(error)return toast('Email atau password salah');
  admin=await isAdmin();
  if(!admin){await sb.auth.signOut();return toast('Akun ini bukan admin')}
  await loadShop();
};

const odView=V.od;
let fetchingBukti=false;
V.od=()=>{
  if(admin){
    const cur=db.o[oid];
    if(cur&&!cur.bukti&&!fetchingBukti){
      fetchingBukti=true;
      loadOrdersAdmin().finally(()=>{fetchingBukti=false;draw()});
    }
    return odView()+`<div class="g"><button class="main" style="background:#dc2626" onclick="delOrder(this)">Hapus pesanan</button></div>`;
  }
  const o=db.o[oid];
  return back+(o?`<div class="g"><h3>Detail pesanan</h3><p>Kode: <b>${esc(o.code||'-')}</b></p><p>Produk: ${esc(o.item||'-')}</p><p>Status: <b>${esc(o.st||'-')}</b></p></div>`:'<p class="m">Pesanan tidak ditemukan.</p>');
};

async function realId(o){
  if(o.id)return o.id;
  if(!o.code)return null;
  const {data}=await sb.from('orders').select('id').eq('code',o.code).maybeSingle();
  return data?.id||null;
}

delOrder=async b=>{
  if(!admin)return toast('Masuk admin dulu');
  if(!b.dataset.ok){b.dataset.ok=1;b.textContent='Yakin hapus? Tekan sekali lagi';return}
  const o=db.o[oid];
  const id=o&&await realId(o);
  if(!id)return toast('Pesanan tidak ditemukan di database');
  const {error}=await sb.from('orders').delete().eq('id',id);
  if(error)return toast('Gagal hapus: '+error.message);
  const files=[o.proofPath,o.photoPath].filter(Boolean);
  if(files.length)await sb.storage.from('bukti').remove(files);
  await loadShop();
  go('admin');
  toast('Pesanan dihapus');
};

const pesOld=V.pes;
const waMsg=o=>`Halo admin DZ STORE, saya ${o.nama||''} sudah memesan ${o.item||''} dengan kode ${o.code||''}. Mohon segera dikonfirmasi. Terima kasih.`;
V.pes=()=>{
  const base=typeof pesOld=='function'?pesOld():'';
  if(admin||!db.o.length)return base;
  return base+db.o.map(o=>`<div class="g"><b>${esc(o.item||'Pesanan')}</b><p class="m">Kode: ${esc(o.code||'-')} · ${esc(o.st||'')}</p><a href="https://wa.me/62895626715554?text=${encodeURIComponent(waMsg(o))}" target="_blank" rel="noopener" style="display:block;text-align:center;text-decoration:none;background:#25D366;color:#fff;border-radius:10px;padding:12px;font-weight:700">Lapor admin via WhatsApp</a></div>`).join('');
};

const adminView=V.admin;
V.admin=()=>adminView().replace('Nama admin','Email admin').replace('Kode admin','Password admin').replace('name="a"','type="email" name="a"');

(async()=>{
  const {data}=await sb.auth.getSession();
  admin=!!data.session&&await isAdmin();
  await loadShop();
  setInterval(()=>{if(!admin&&page=='home')loadShop()},30000);
})();
})();
