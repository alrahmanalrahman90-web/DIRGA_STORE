-- DZ STORE: jalankan SEKALI di Supabase > SQL Editor, setelah dzstore_1.sql
-- Menambah kolom asal follower dan ketentuan, serta fungsi pesanan yang memeriksa pilihan.

alter table products add column if not exists variants text not null default '';
alter table products add column if not exists rules text not null default '';

drop function if exists create_order(bigint,text,text,int,boolean,text,text,text,text,text);

create function create_order(p_product bigint,p_buyer text,p_wa text,p_qty int,p_premium boolean,
 p_target text,p_note text,p_method text,p_proof text,p_photo text,p_variant text default '')
returns json language plpgsql security definer set search_path=public as $$
declare p products; o orders; q int := 1; t bigint; v text := '';
begin
 select * into p from products where id=p_product and active;
 if not found or (p.type='akun' and p.stock<1) then raise exception 'Produk tidak tersedia'; end if;
 if p.variants<>'' then
  if coalesce(trim(p_variant),'')='' or not exists(
    select 1 from regexp_split_to_table(p.variants,E'\n') x where trim(x)=trim(p_variant)) then
   raise exception 'Pilihan asal tidak valid';
  end if;
  v := trim(p_variant);
 end if;
 t := p.price;
 if p.type='panel' then
  if p_qty is null or p_qty<1 or p_qty>1000000 then raise exception 'Jumlah tidak valid'; end if;
  q := p_qty;
  t := round(p.price::numeric*q/1000*(case when p_premium then 1.5 else 1 end));
 end if;
 insert into orders(product_id,item,buyer,wa,qty,total,target,note,method,proof,photo)
 values(p.id,concat_ws(' ',p.platform,p.name)||case when v<>'' then ' ('||v||')' else '' end,
        p_buyer,p_wa,q,t,p_target,p_note,p_method,p_proof,p_photo)
 returning * into o;
 return json_build_object('code',o.code,'token',o.token);
end $$;

-- Tambahan: admin bisa membaca statusnya sendiri, dan jumlah terjual otomatis
create policy a_self on admin_users for select using(user_id=auth.uid());

alter table products add column if not exists sold int not null default 0;

create function bump_sold() returns trigger language plpgsql security definer set search_path=public as $$
begin
 if new.status='Selesai' and old.status<>'Selesai' and new.product_id is not null then
  update products set sold=sold+1 where id=new.product_id;
 end if;
 return new;
end $$;
create trigger orders_sold after update of status on orders for each row execute function bump_sold();
