-- DZ STORE: jalankan SEKALI di Supabase > SQL Editor (proyek baru)
create table admin_users(user_id uuid primary key references auth.users on delete cascade);
create table products(
 id bigint generated always as identity primary key,
 type text not null check(type in('akun','panel','jas')), platform text,
 name text not null, price int not null check(price>=0), stock int not null default 1 check(stock>=0),
 description text, images text[] not null default '{}' check(cardinality(images)<=10),
 speed text not null default 'Cepat', duration int not null default 30, unit text not null default 'Menit',
 active boolean not null default true, created_at timestamptz not null default now());
create table orders(
 id uuid primary key default gen_random_uuid(),
 code text unique not null default 'DZ-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
 token uuid unique not null default gen_random_uuid(),
 product_id bigint references products on delete set null, item text not null,
 buyer text not null, wa text not null, qty int not null, total bigint not null,
 target text, note text, method text not null check(method in('QRIS','DANA','OVO','GoPay')),
 proof text not null, photo text,
 status text not null default 'Menunggu konfirmasi admin' check(status in
  ('Menunggu konfirmasi admin','Pembayaran berhasil','Sedang diproses','Selesai','Ditolak / dibatalkan')),
 created_at timestamptz not null default now());
create table settings(id int primary key default 1 check(id=1), data jsonb not null default '{}');
insert into settings default values;

create function is_admin() returns boolean language sql stable security definer set search_path=public
as $$ select exists(select 1 from admin_users where user_id=auth.uid()) $$;

alter table admin_users enable row level security;
alter table products enable row level security;
alter table orders enable row level security;
alter table settings enable row level security;
create policy p_read on products for select using(active or is_admin());
create policy p_admin on products for all using(is_admin()) with check(is_admin());
create policy s_read on settings for select using(true);
create policy s_admin on settings for all using(is_admin()) with check(is_admin());
create policy o_admin on orders for all using(is_admin()) with check(is_admin());

-- Pembeli memesan lewat fungsi ini, harga dihitung di server
create function create_order(p_product bigint,p_buyer text,p_wa text,p_qty int,p_premium boolean,
 p_target text,p_note text,p_method text,p_proof text,p_photo text)
returns json language plpgsql security definer set search_path=public as $$
declare p products; o orders; q int := 1; t bigint;
begin
 select * into p from products where id=p_product and active;
 if not found or (p.type='akun' and p.stock<1) then raise exception 'Produk tidak tersedia'; end if;
 t := p.price;
 if p.type='panel' then
  if p_qty is null or p_qty<100 or p_qty>1000000 then raise exception 'Jumlah tidak valid'; end if;
  q := p_qty;
  t := round(p.price::numeric*q/1000*(case when p_premium then 1.5 else 1 end));
 end if;
 insert into orders(product_id,item,buyer,wa,qty,total,target,note,method,proof,photo)
 values(p.id,concat_ws(' ',p.platform,p.name),p_buyer,p_wa,q,t,p_target,p_note,p_method,p_proof,p_photo)
 returning * into o;
 return json_build_object('code',o.code,'token',o.token);
end $$;

-- Cek status lewat tautan privat
create function get_order(p_token uuid) returns json language sql stable security definer set search_path=public
as $$ select json_build_object('code',code,'item',item,'buyer',buyer,'total',total,'method',method,
 'status',status,'created_at',created_at) from orders where token=p_token $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('foto','foto',true,3145728,'{image/jpeg,image/png,image/webp}'),
 ('bukti','bukti',false,3145728,'{image/jpeg,image/png,image/webp}');
create policy admin_files on storage.objects for all to authenticated
 using(bucket_id in('foto','bukti') and public.is_admin())
 with check(bucket_id in('foto','bukti') and public.is_admin());
create policy upload_bukti on storage.objects for insert to anon,authenticated with check(bucket_id='bukti');

alter publication supabase_realtime add table products, orders;
