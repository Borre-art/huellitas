create table public.huellitas_adopciones (
  id uuid primary key,
  autor uuid not null default auth.uid() references auth.users(id) on delete cascade,
  espacio smallint not null check (espacio between 1 and 3),
  nombre text not null check (length(trim(nombre)) between 1 and 60),
  especie text not null check (especie in ('Gato','Perro','Otra')),
  zona text not null check (length(trim(zona)) between 1 and 80),
  descripcion text not null check (length(trim(descripcion)) between 1 and 600),
  contacto text not null check (length(trim(contacto)) between 3 and 100),
  miniatura text check (miniatura is null or (octet_length(miniatura) = 65536 and miniatura !~ '[^A-Za-z0-9+/]')),
  creado timestamptz not null default now(),
  unique (autor, espacio)
);
alter table public.huellitas_adopciones enable row level security;
revoke all on public.huellitas_adopciones from public, anon, authenticated;
grant select, delete on public.huellitas_adopciones to authenticated;
grant insert (id,espacio,nombre,especie,zona,descripcion,contacto,miniatura) on public.huellitas_adopciones to authenticated;
create policy leer_anuncios on public.huellitas_adopciones for select to authenticated using (true);
create policy publicar_anuncio on public.huellitas_adopciones for insert to authenticated with check (autor = (select auth.uid()));
create policy retirar_anuncio on public.huellitas_adopciones for delete to authenticated using (autor = (select auth.uid()));
create index huellitas_adopciones_recientes on public.huellitas_adopciones (creado desc,id desc);

create function public.huellitas_publicar_adopcion(
  p_id uuid, p_nombre text, p_especie text, p_zona text,
  p_descripcion text, p_contacto text, p_miniatura text default null
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  lugar smallint;
  creado_id uuid;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  -- Serialize submissions from one account, including retries.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(auth.uid()::text, 0));
  if exists (select 1 from public.huellitas_adopciones where id=p_id and autor=auth.uid()) then return p_id; end if;
  for lugar in 1..3 loop
    insert into public.huellitas_adopciones (id,espacio,nombre,especie,zona,descripcion,contacto,miniatura)
    values (p_id,lugar,trim(p_nombre),p_especie,trim(p_zona),trim(p_descripcion),trim(p_contacto),p_miniatura)
    on conflict (autor,espacio) do nothing returning id into creado_id;
    if creado_id is not null then return creado_id; end if;
  end loop;
  raise exception using errcode='P0001', message='limite_anuncios';
end;
$$;
revoke all on function public.huellitas_publicar_adopcion(uuid,text,text,text,text,text,text) from public, anon;
grant execute on function public.huellitas_publicar_adopcion(uuid,text,text,text,text,text,text) to authenticated;
