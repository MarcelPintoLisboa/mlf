-- Níveis de usuário, permissões de cada nível e festas do condomínio.
-- Execute depois de 20261227150000_mlf_gestao_usuarios.sql. Pode ser repetido sem problema.
--
-- Níveis: proprietario, inquilino, dependente e admin. O administrador geral pode tudo.
-- Moradores só recebem permissões de consulta e reserva; as de gestão são exclusivas do
-- nível admin, e o próprio banco recusa qualquer outra combinação.

begin;

create table if not exists public.mlf_permissoes (
  nivel      text not null check (nivel in ('proprietario', 'inquilino', 'dependente', 'admin')),
  permissao  text not null,
  primary key (nivel, permissao)
);
alter table public.mlf_permissoes drop constraint if exists mlf_permissoes_validas;
alter table public.mlf_permissoes add constraint mlf_permissoes_validas check (
  permissao in ('ver_documentos', 'reservar', 'ver_camera', 'ver_festas')
  or (nivel = 'admin' and permissao in
      ('publicar_documentos', 'gerir_reservas', 'gerir_usuarios', 'gerir_cameras', 'gerir_festas')));
alter table public.mlf_permissoes enable row level security;
revoke all on public.mlf_permissoes from anon, authenticated;
grant select on public.mlf_permissoes to anon;

-- Configuração inicial, só na primeira execução.
insert into public.mlf_permissoes (nivel, permissao)
select n, p
from unnest(array['proprietario', 'inquilino', 'dependente', 'admin']) n
cross join unnest(array['ver_documentos', 'reservar', 'ver_camera', 'ver_festas', 'publicar_documentos',
                        'gerir_reservas', 'gerir_usuarios', 'gerir_cameras', 'gerir_festas']) p
where not exists (select 1 from public.mlf_permissoes)
  and (n = 'admin' or p in ('ver_documentos', 'reservar', 'ver_camera', 'ver_festas'));

-- Completa bancos que receberam os níveis antes de existirem as festas.
insert into public.mlf_permissoes (nivel, permissao)
select v.nivel, v.permissao
from (values ('proprietario', 'ver_festas'), ('inquilino', 'ver_festas'), ('dependente', 'ver_festas'),
             ('admin', 'ver_festas'), ('admin', 'gerir_festas')) v (nivel, permissao)
where to_regclass('public.mlf_festas') is null
on conflict do nothing;

create or replace function public.mlf_pode(p_permissao text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.mlf_usuarios u
     where u.id = public.mlf_usuario_id() and u.status = 'aprovado'
       and (u.papel = 'geral' or exists (
         select 1 from public.mlf_permissoes p
          where p.nivel = case when u.papel = 'admin' then 'admin' else u.vinculo end
            and p.permissao = p_permissao)));
$$;

create or replace function public.mlf_minhas_permissoes() returns setof text
language sql stable security definer set search_path = '' as $$
  select p from unnest(array['ver_documentos', 'reservar', 'ver_camera', 'ver_festas', 'publicar_documentos',
                             'gerir_reservas', 'gerir_usuarios', 'gerir_cameras', 'gerir_festas']) p
   where public.mlf_pode(p);
$$;

create or replace function public.mlf_definir_permissao(p_nivel text, p_permissao text, p_permitir boolean)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_geral() then
    raise exception 'Só o administrador geral pode alterar os níveis.';
  end if;
  if p_permitir then
    insert into public.mlf_permissoes values (p_nivel, p_permissao) on conflict do nothing;
  else
    delete from public.mlf_permissoes where nivel = p_nivel and permissao = p_permissao;
  end if;
exception when check_violation then
  raise exception 'Este nível não pode receber essa permissão.';
end $$;

-- ------------------------------ funções que passam a respeitar o nível

create or replace function public.mlf_int_exigir_gestao(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_papel text;
begin
  if not public.mlf_pode('gerir_usuarios') then
    raise exception 'Seu nível não permite gerir usuários.';
  end if;
  select papel into v_papel from public.mlf_usuarios where id = p_id for update;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
  if v_papel = 'geral' or p_id = public.mlf_usuario_id() then
    raise exception 'Este acesso não pode ser alterado por aqui.';
  end if;
  if v_papel = 'admin' and not public.mlf_geral() then
    raise exception 'Só o administrador geral pode alterar outro administrador.';
  end if;
end $$;

create or replace function public.mlf_criar_usuario(
  p_nome text, p_telefone text, p_apartamento text, p_vinculo text, p_email text, p_papel text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_senha text := encode(extensions.gen_random_bytes(5), 'hex');
begin
  if not public.mlf_pode('gerir_usuarios') then
    raise exception 'Seu nível não permite gerir usuários.';
  end if;
  if p_papel is null or p_papel not in ('morador', 'admin') or (p_papel = 'admin' and not public.mlf_geral()) then
    raise exception 'Só o administrador geral pode nomear administradores.';
  end if;
  insert into public.mlf_usuarios (nome, telefone, apartamento, vinculo, email, papel, status, trocar_senha)
  values (btrim(p_nome), btrim(p_telefone), upper(btrim(p_apartamento)), p_vinculo,
          lower(btrim(p_email)), p_papel, 'aprovado', true)
  returning id into v_id;
  perform public.mlf_int_gravar_senha(v_id, v_senha);
  return v_senha;
exception when unique_violation then
  raise exception 'Este e-mail já está cadastrado.';
end $$;

create or replace function public.mlf_editar_usuario(
  p_id uuid, p_nome text, p_telefone text, p_apartamento text, p_vinculo text, p_email text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_pode('gerir_usuarios') or p_id is distinct from public.mlf_usuario_id() then
    perform public.mlf_int_exigir_gestao(p_id);
  end if;
  update public.mlf_usuarios
     set nome = btrim(p_nome), telefone = btrim(p_telefone), apartamento = upper(btrim(p_apartamento)),
         vinculo = p_vinculo, email = lower(btrim(p_email))
   where id = p_id;
exception when unique_violation then
  raise exception 'Este e-mail já está cadastrado.';
end $$;

create or replace function public.mlf_definir_nivel(p_id uuid, p_nivel text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.mlf_int_exigir_gestao(p_id);
  if p_nivel = 'admin' then
    if not public.mlf_geral() then
      raise exception 'Só o administrador geral pode nomear administradores.';
    end if;
    update public.mlf_usuarios set papel = 'admin' where id = p_id;
  elsif p_nivel in ('proprietario', 'inquilino', 'dependente') then
    update public.mlf_usuarios set papel = 'morador', vinculo = p_nivel where id = p_id;
  else
    raise exception 'Nível inválido.';
  end if;
end $$;

create or replace function public.mlf_reservar(
  p_data date, p_convidados integer, p_observacao text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario public.mlf_usuarios;
  v_admin   boolean := public.mlf_pode('gerir_reservas');
  v_cfg     public.mlf_configuracoes;
  v_ativas  integer;
  v_id      uuid;
begin
  select * into v_usuario from public.mlf_usuarios
   where id = public.mlf_usuario_id() and status = 'aprovado';
  if not found then
    raise exception 'Seu cadastro ainda não foi aprovado.';
  end if;
  if not public.mlf_pode('reservar') then
    raise exception 'Seu nível não permite reservar o salão.';
  end if;
  select * into v_cfg from public.mlf_configuracoes where id = 1;

  if p_data is null or p_data < public.mlf_hoje() then
    raise exception 'Escolha uma data futura.';
  end if;
  if coalesce(p_convidados, -1) < 0 or p_convidados > v_cfg.salao_capacidade then
    raise exception 'O salão comporta até % pessoas.', v_cfg.salao_capacidade;
  end if;

  if not v_admin then
    if p_data < public.mlf_hoje() + v_cfg.antecedencia_min_dias then
      raise exception 'Reserve com pelo menos % dia(s) de antecedência.', v_cfg.antecedencia_min_dias;
    end if;
    if p_data > public.mlf_hoje() + v_cfg.antecedencia_max_dias then
      raise exception 'Reservas podem ser feitas com até % dias de antecedência.', v_cfg.antecedencia_max_dias;
    end if;
    -- O limite vale por apartamento; a trava evita dois pedidos simultâneos.
    perform pg_advisory_xact_lock(hashtext('mlf_reserva:' || v_usuario.apartamento));
    select count(*) into v_ativas from public.mlf_reservas
     where apartamento = v_usuario.apartamento
       and status in ('pendente', 'aprovada') and data >= public.mlf_hoje();
    if v_ativas >= v_cfg.max_reservas_ativas then
      raise exception 'Seu apartamento já atingiu o limite de % reserva(s) ativa(s).', v_cfg.max_reservas_ativas;
    end if;
  end if;

  insert into public.mlf_reservas (morador_id, apartamento, data, convidados, observacao, status)
  values (v_usuario.id, v_usuario.apartamento, p_data, p_convidados, nullif(btrim(p_observacao), ''),
          case when v_cfg.exige_aprovacao and not v_admin then 'pendente' else 'aprovada' end)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Esta data já está reservada.';
end $$;

create or replace function public.mlf_cancelar_reserva(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.mlf_reservas set status = 'cancelada'
   where id = p_id and status in ('pendente', 'aprovada') and data >= public.mlf_hoje()
     and ((morador_id = public.mlf_usuario_id() and public.mlf_aprovado()) or public.mlf_pode('gerir_reservas'));
  if not found then
    raise exception 'Esta reserva não pode ser cancelada.';
  end if;
end $$;

create or replace function public.mlf_decidir_reserva(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_pode('gerir_reservas') then
    raise exception 'Seu nível não permite aprovar reservas.';
  end if;
  update public.mlf_reservas
     set status = case when p_aprovar then 'aprovada' else 'recusada' end,
         motivo = nullif(btrim(p_motivo), ''), decidido_por = public.mlf_usuario_id()
   where id = p_id and status = 'pendente';
  if not found then
    raise exception 'Esta reserva já foi analisada.';
  end if;
end $$;

-- --------------------------------------------------- segurança por linha

drop policy if exists mlf_permissoes_ler on public.mlf_permissoes;
create policy mlf_permissoes_ler on public.mlf_permissoes for select to anon
  using ((select public.mlf_admin()));

-- Quem aprova reservas precisa ver o nome e o telefone de quem pediu.
alter policy mlf_usuarios_ler on public.mlf_usuarios
  using (id = (select public.mlf_usuario_id()) or (select public.mlf_pode('gerir_usuarios'))
         or (select public.mlf_pode('gerir_reservas')));
alter policy mlf_reservas_ler on public.mlf_reservas
  using ((morador_id = (select public.mlf_usuario_id()) and (select public.mlf_aprovado()))
         or (select public.mlf_pode('gerir_reservas')));
alter policy mlf_documentos_ler on public.mlf_documentos
  using ((select public.mlf_pode('ver_documentos')) or (select public.mlf_pode('publicar_documentos')));
alter policy mlf_documentos_criar on public.mlf_documentos
  with check ((select public.mlf_pode('publicar_documentos')));
alter policy mlf_documentos_excluir on public.mlf_documentos
  using ((select public.mlf_pode('publicar_documentos')));
alter policy mlf_configuracoes_alterar on public.mlf_configuracoes
  using ((select public.mlf_pode('gerir_reservas'))) with check ((select public.mlf_pode('gerir_reservas')));
alter policy mlf_cameras_ler on public.mlf_cameras
  using ((ativa and (select public.mlf_pode('ver_camera'))) or (select public.mlf_pode('gerir_cameras')));
alter policy mlf_cameras_criar on public.mlf_cameras
  with check ((select public.mlf_pode('gerir_cameras')));
alter policy mlf_cameras_alterar on public.mlf_cameras
  using ((select public.mlf_pode('gerir_cameras'))) with check ((select public.mlf_pode('gerir_cameras')));
alter policy mlf_cameras_excluir on public.mlf_cameras
  using ((select public.mlf_pode('gerir_cameras')));

drop policy if exists mlf_arquivos_ler on storage.objects;
drop policy if exists mlf_arquivos_enviar on storage.objects;
drop policy if exists mlf_arquivos_excluir on storage.objects;
create policy mlf_arquivos_ler on storage.objects for select to anon
  using (bucket_id = 'mlf-documentos'
         and ((select public.mlf_pode('ver_documentos')) or (select public.mlf_pode('publicar_documentos'))));
create policy mlf_arquivos_enviar on storage.objects for insert to anon
  with check (bucket_id = 'mlf-documentos' and (select public.mlf_pode('publicar_documentos')));
create policy mlf_arquivos_excluir on storage.objects for delete to anon
  using (bucket_id = 'mlf-documentos' and (select public.mlf_pode('publicar_documentos')));

-- ---------------------------------------------------------------- festas

create table if not exists public.mlf_festas (
  id              uuid primary key default gen_random_uuid(),
  titulo          text not null check (char_length(btrim(titulo)) between 3 and 120),
  data            date not null,
  horario         time,
  local           text check (char_length(local) <= 120),
  descricao       text check (char_length(descricao) <= 2000),
  valor           numeric(10, 2) check (valor >= 0),
  link_pagamento  text check (link_pagamento ~* '^https://' and char_length(link_pagamento) <= 1000),
  pagar_ate       date,
  publicada       boolean not null default true,
  criado_em       timestamptz not null default now()
);
create index if not exists mlf_festas_data_idx on public.mlf_festas (data);
alter table public.mlf_festas enable row level security;
revoke all on public.mlf_festas from anon, authenticated;
grant select, insert, update, delete on public.mlf_festas to anon;

drop policy if exists mlf_festas_ler on public.mlf_festas;
drop policy if exists mlf_festas_criar on public.mlf_festas;
drop policy if exists mlf_festas_alterar on public.mlf_festas;
drop policy if exists mlf_festas_excluir on public.mlf_festas;
create policy mlf_festas_ler on public.mlf_festas for select to anon
  using ((publicada and (select public.mlf_pode('ver_festas'))) or (select public.mlf_pode('gerir_festas')));
create policy mlf_festas_criar on public.mlf_festas for insert to anon
  with check ((select public.mlf_pode('gerir_festas')));
create policy mlf_festas_alterar on public.mlf_festas for update to anon
  using ((select public.mlf_pode('gerir_festas'))) with check ((select public.mlf_pode('gerir_festas')));
create policy mlf_festas_excluir on public.mlf_festas for delete to anon
  using ((select public.mlf_pode('gerir_festas')));

revoke execute on function public.mlf_pode(text), public.mlf_minhas_permissoes(),
  public.mlf_definir_permissao(text, text, boolean), public.mlf_definir_nivel(uuid, text) from public, authenticated;
grant execute on function public.mlf_pode(text), public.mlf_minhas_permissoes(),
  public.mlf_definir_permissao(text, text, boolean), public.mlf_definir_nivel(uuid, text) to anon;

commit;

notify pgrst, 'reload schema';
