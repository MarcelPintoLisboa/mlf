-- Conexão de câmera por código. Execute depois de 20261228090000_mlf_ocorrencias.sql.
-- Pode ser repetido sem problema.
--
-- A Gestão gera um código de uso único; o conector, em um computador do condomínio, troca o
-- código por uma chave própria e passa a informar o endereço do vídeo.

begin;

alter table public.mlf_cameras add column if not exists visto_em timestamptz;

create table if not exists public.mlf_conectores (
  id             uuid primary key default gen_random_uuid(),
  nome           text not null check (char_length(btrim(nome)) between 2 and 80),
  codigo_hash    bytea unique,
  codigo_expira  timestamptz,
  token_hash     bytea unique,
  camera_id      uuid references public.mlf_cameras (id) on delete cascade,
  criado_em      timestamptz not null default now()
);
create index if not exists mlf_conectores_camera_idx on public.mlf_conectores (camera_id);
alter table public.mlf_conectores enable row level security;
revoke all on public.mlf_conectores from anon, authenticated;

create or replace function public.mlf_gerar_codigo_camera(p_nome text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_letras  constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32, sem 0/O e 1/I
  v_bytes   bytea := extensions.gen_random_bytes(8);
  v_codigo  text := '';
begin
  if not public.mlf_pode('gerir_cameras') then
    raise exception 'Seu nível não permite configurar câmeras.';
  end if;
  for i in 0..7 loop
    v_codigo := v_codigo || substr(v_letras, (get_byte(v_bytes, i) & 31) + 1, 1);
  end loop;
  delete from public.mlf_conectores where token_hash is null and codigo_expira < now();
  insert into public.mlf_conectores (nome, codigo_hash, codigo_expira)
  values (btrim(p_nome), sha256(convert_to(v_codigo, 'UTF8')), now() + interval '30 minutes');
  return v_codigo;
end $$;

-- Usada pelo conector: o código vale uma vez e vira uma chave permanente.
create or replace function public.mlf_parear_camera(p_codigo text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  update public.mlf_conectores
     set codigo_hash = null, codigo_expira = null, token_hash = sha256(convert_to(v_token, 'UTF8'))
   where codigo_hash = sha256(convert_to(upper(regexp_replace(p_codigo, '[^A-Za-z0-9]', '', 'g')), 'UTF8'))
     and codigo_expira > now();
  if not found then
    raise exception 'Código inválido ou vencido. Gere outro em Gestão > Câmeras.';
  end if;
  return v_token;
end $$;

-- Usada pelo conector ao ligar e a cada minuto. Excluir a câmera na Gestão encerra o conector.
create or replace function public.mlf_publicar_camera(p_token text, p_url text, p_usuario text, p_senha text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_conector public.mlf_conectores;
begin
  select * into v_conector from public.mlf_conectores
   where token_hash = sha256(convert_to(p_token, 'UTF8')) for update;
  if not found then
    raise exception 'CONECTOR_REMOVIDO';
  end if;
  if v_conector.camera_id is null then
    insert into public.mlf_cameras (nome, tipo, url, usuario, senha, visto_em)
    values (v_conector.nome, 'hls', p_url, p_usuario, p_senha, now())
    returning id into v_conector.camera_id;
    update public.mlf_conectores set camera_id = v_conector.camera_id where id = v_conector.id;
  else
    update public.mlf_cameras set url = p_url, usuario = p_usuario, senha = p_senha, visto_em = now()
     where id = v_conector.camera_id;
  end if;
end $$;

revoke execute on function public.mlf_gerar_codigo_camera(text), public.mlf_parear_camera(text),
  public.mlf_publicar_camera(text, text, text, text) from public, authenticated;
grant execute on function public.mlf_gerar_codigo_camera(text), public.mlf_parear_camera(text),
  public.mlf_publicar_camera(text, text, text, text) to anon;

commit;

notify pgrst, 'reload schema';
