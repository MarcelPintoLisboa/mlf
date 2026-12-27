-- Controle de acesso próprio do condomínio.
-- Execute depois de 20261227000000_mlf_inicial.sql, uma única vez.
--
-- Usuários, senhas e sessões passam a ficar em tabelas mlf_. O sistema deixa de
-- usar auth.users, que pertence aos outros sistemas do projeto. Este script só LÊ
-- auth.users, uma vez, para trazer quem já se cadastrou no condomínio.

begin;

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- tabelas

alter table public.mlf_moradores rename to mlf_usuarios;
alter table public.mlf_usuarios drop constraint mlf_moradores_id_fkey;
alter table public.mlf_usuarios alter column id set default gen_random_uuid();
alter table public.mlf_usuarios drop constraint mlf_moradores_papel_check;
alter table public.mlf_usuarios add constraint mlf_usuarios_papel_check
  check (papel in ('morador', 'admin', 'geral'));
alter table public.mlf_usuarios add constraint mlf_usuarios_email_check
  check (char_length(email) <= 200 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') not valid;
alter table public.mlf_usuarios add column trocar_senha boolean not null default false;
create unique index mlf_usuarios_email_unico on public.mlf_usuarios (lower(email));
-- Só pode existir um administrador geral.
create unique index mlf_usuarios_geral_unico on public.mlf_usuarios (papel) where papel = 'geral';

-- Sem permissão de leitura para ninguém: só as funções abaixo usam estas duas tabelas.
create table public.mlf_credenciais (
  usuario_id     uuid primary key references public.mlf_usuarios (id) on delete cascade,
  senha_hash     text not null,
  tentativas     integer not null default 0,
  bloqueado_ate  timestamptz
);
create table public.mlf_sessoes (
  token_hash  bytea primary key,
  usuario_id  uuid not null references public.mlf_usuarios (id) on delete cascade,
  criado_em   timestamptz not null default now(),
  expira_em   timestamptz not null default now() + interval '30 days'
);
create index mlf_sessoes_usuario_idx on public.mlf_sessoes (usuario_id);
alter table public.mlf_credenciais enable row level security;
alter table public.mlf_sessoes     enable row level security;
revoke all on public.mlf_credenciais, public.mlf_sessoes from anon, authenticated;

-- ------------------------------------------- aproveita os cadastros feitos

-- Quem enviou o cadastro, mas não chegou a confirmar o e-mail ou a entrar.
insert into public.mlf_usuarios (id, nome, telefone, apartamento, vinculo, email)
select u.id, btrim(d ->> 'nome'), btrim(d ->> 'telefone'), upper(btrim(d ->> 'apartamento')),
       d ->> 'vinculo', lower(u.email)
from auth.users u cross join lateral (select u.raw_user_meta_data -> 'mlf' as d) x
where jsonb_typeof(d) = 'object'
  and char_length(btrim(d ->> 'nome')) between 3 and 120
  and char_length(btrim(d ->> 'telefone')) between 8 and 20
  and char_length(btrim(d ->> 'apartamento')) between 1 and 10
  and d ->> 'vinculo' in ('proprietario', 'inquilino', 'dependente')
  and char_length(u.email) <= 200 and u.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
on conflict do nothing;

-- Mantém a senha atual dessas pessoas. Daqui em diante, cada sistema tem a sua.
insert into public.mlf_credenciais (usuario_id, senha_hash)
select m.id, u.encrypted_password
from public.mlf_usuarios m join auth.users u on u.id = m.id
where u.encrypted_password like '$2%';

-- ------------------------------------------------------ sessão e permissões

-- O aplicativo envia o código da sessão no cabeçalho x-mlf-sessao.
create function public.mlf_token_hash() returns bytea
language sql stable set search_path = '' as $$
  select sha256(convert_to(
    nullif(current_setting('request.headers', true), '')::json ->> 'x-mlf-sessao', 'UTF8'));
$$;

create function public.mlf_usuario_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select usuario_id from public.mlf_sessoes
   where token_hash = public.mlf_token_hash() and expira_em > now();
$$;

create or replace function public.mlf_aprovado() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mlf_usuarios
                 where id = public.mlf_usuario_id() and status = 'aprovado');
$$;

create or replace function public.mlf_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mlf_usuarios
                 where id = public.mlf_usuario_id() and status = 'aprovado'
                   and papel in ('admin', 'geral'));
$$;

create function public.mlf_geral() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mlf_usuarios
                 where id = public.mlf_usuario_id() and status = 'aprovado' and papel = 'geral');
$$;

-- ------------------------------------------ funções internas (sem acesso externo)

create function public.mlf_int_validar_senha(p_senha text) returns void
language plpgsql set search_path = '' as $$
begin
  -- O bcrypt ignora o que passa de 72 bytes.
  if p_senha is null or char_length(p_senha) < 8 or octet_length(p_senha) > 72 then
    raise exception 'A senha precisa ter entre 8 e 72 caracteres.';
  end if;
end $$;

create function public.mlf_int_gravar_senha(p_id uuid, p_senha text) returns void
language sql set search_path = '' as $$
  insert into public.mlf_credenciais (usuario_id, senha_hash)
  values (p_id, extensions.crypt(p_senha, extensions.gen_salt('bf', 10)))
  on conflict (usuario_id) do update
    set senha_hash = excluded.senha_hash, tentativas = 0, bloqueado_ate = null;
$$;

create function public.mlf_int_abrir_sessao(p_id uuid) returns text
language plpgsql set search_path = '' as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  delete from public.mlf_sessoes where usuario_id = p_id and expira_em < now();
  insert into public.mlf_sessoes (token_hash, usuario_id)
  values (sha256(convert_to(v_token, 'UTF8')), p_id);
  return v_token;
end $$;

-- ------------------------------------------------------- cadastro e entrada

drop function public.mlf_cadastrar(text, text, text, text);
create function public.mlf_cadastrar(
  p_nome text, p_telefone text, p_apartamento text, p_vinculo text, p_email text, p_senha text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  perform public.mlf_int_validar_senha(p_senha);
  if btrim(p_email) !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Informe um e-mail válido.';
  end if;
  -- Freio simples contra cadastros automáticos em massa.
  if (select count(*) from public.mlf_usuarios
      where status = 'pendente' and criado_em > now() - interval '1 hour') >= 30 then
    raise exception 'Muitos cadastros neste momento. Tente de novo mais tarde.';
  end if;

  insert into public.mlf_usuarios (nome, telefone, apartamento, vinculo, email)
  values (btrim(p_nome), btrim(p_telefone), upper(btrim(p_apartamento)), p_vinculo, lower(btrim(p_email)))
  returning id into v_id;
  perform public.mlf_int_gravar_senha(v_id, p_senha);
  return public.mlf_int_abrir_sessao(v_id);
exception when unique_violation then
  raise exception 'Este e-mail já está cadastrado. Entre com a sua senha.';
end $$;

-- Devolve {"token"} ou {"erro"}. Não lança exceção em senha errada porque isso
-- desfaria a contagem de tentativas.
create function public.mlf_entrar(p_email text, p_senha text) returns json
language plpgsql security definer set search_path = '' as $$
declare
  v_cred public.mlf_credenciais;
begin
  select c.* into v_cred from public.mlf_credenciais c
    join public.mlf_usuarios u on u.id = c.usuario_id
   where lower(u.email) = lower(btrim(p_email)) for update of c;

  if not found then
    -- Gasta o mesmo tempo, para não revelar quais e-mails existem.
    perform extensions.crypt(coalesce(p_senha, ''), extensions.gen_salt('bf', 10));
    return json_build_object('erro', 'E-mail ou senha incorretos.');
  end if;
  if v_cred.bloqueado_ate > now() then
    return json_build_object('erro', 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
  end if;
  if extensions.crypt(coalesce(p_senha, ''), v_cred.senha_hash) <> v_cred.senha_hash then
    update public.mlf_credenciais
       set tentativas = case when tentativas >= 4 then 0 else tentativas + 1 end,
           bloqueado_ate = case when tentativas >= 4 then now() + interval '15 minutes' end
     where usuario_id = v_cred.usuario_id;
    return json_build_object('erro', 'E-mail ou senha incorretos.');
  end if;

  update public.mlf_credenciais set tentativas = 0, bloqueado_ate = null
   where usuario_id = v_cred.usuario_id;
  return json_build_object('token', public.mlf_int_abrir_sessao(v_cred.usuario_id));
end $$;

create function public.mlf_sair() returns void
language sql security definer set search_path = '' as $$
  delete from public.mlf_sessoes where token_hash = public.mlf_token_hash();
$$;

create function public.mlf_meu_cadastro() returns setof public.mlf_usuarios
language sql stable security definer set search_path = '' as $$
  select * from public.mlf_usuarios where id = public.mlf_usuario_id();
$$;

create function public.mlf_corrigir_cadastro(
  p_nome text, p_telefone text, p_apartamento text, p_vinculo text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.mlf_usuarios
     set nome = btrim(p_nome), telefone = btrim(p_telefone),
         apartamento = upper(btrim(p_apartamento)), vinculo = p_vinculo
   where id = public.mlf_usuario_id() and status = 'pendente';
  if not found then
    raise exception 'Seu cadastro já foi analisado. Fale com a administração para alterá-lo.';
  end if;
end $$;

create function public.mlf_trocar_senha(p_atual text, p_nova text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_id   uuid := public.mlf_usuario_id();
  v_hash text;
begin
  select senha_hash into v_hash from public.mlf_credenciais where usuario_id = v_id;
  if v_hash is null or extensions.crypt(coalesce(p_atual, ''), v_hash) <> v_hash then
    raise exception 'A senha atual está incorreta.';
  end if;
  if p_atual = p_nova then
    raise exception 'A nova senha precisa ser diferente da atual.';
  end if;
  perform public.mlf_int_validar_senha(p_nova);
  perform public.mlf_int_gravar_senha(v_id, p_nova);
  update public.mlf_usuarios set trocar_senha = false where id = v_id;
  -- Desconecta os outros aparelhos.
  delete from public.mlf_sessoes
   where usuario_id = v_id and token_hash <> public.mlf_token_hash();
end $$;

-- ----------------------------------------------------------- administração

-- Administradores cuidam dos moradores; só o administrador geral mexe em administradores.
create function public.mlf_int_exigir_gestao(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_papel text;
begin
  if not public.mlf_admin() then
    raise exception 'Acesso restrito à administração.';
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

drop function public.mlf_atualizar_morador(uuid, text, text, text);
create function public.mlf_atualizar_usuario(
  p_id uuid, p_status text, p_papel text, p_apartamento text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.mlf_int_exigir_gestao(p_id);
  if p_papel not in ('morador', 'admin') or (p_papel = 'admin' and not public.mlf_geral()) then
    raise exception 'Só o administrador geral pode nomear administradores.';
  end if;
  update public.mlf_usuarios
     set status = p_status, papel = p_papel, apartamento = upper(btrim(p_apartamento))
   where id = p_id;
  if p_status = 'bloqueado' then
    delete from public.mlf_sessoes where usuario_id = p_id;
  end if;
end $$;

-- Gera uma senha provisória, que a pessoa é obrigada a trocar ao entrar.
create function public.mlf_redefinir_senha(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_senha text := encode(extensions.gen_random_bytes(5), 'hex');
begin
  perform public.mlf_int_exigir_gestao(p_id);
  perform public.mlf_int_gravar_senha(p_id, v_senha);
  update public.mlf_usuarios set trocar_senha = true where id = p_id;
  delete from public.mlf_sessoes where usuario_id = p_id;
  return v_senha;
end $$;

-- ------------------------------------ funções que usavam auth.uid()

create or replace function public.mlf_reservar(
  p_data date, p_convidados integer, p_observacao text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario public.mlf_usuarios;
  v_admin   boolean := public.mlf_admin();
  v_cfg     public.mlf_configuracoes;
  v_ativas  integer;
  v_id      uuid;
begin
  select * into v_usuario from public.mlf_usuarios
   where id = public.mlf_usuario_id() and status = 'aprovado';
  if not found then
    raise exception 'Seu cadastro ainda não foi aprovado.';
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
     and ((morador_id = public.mlf_usuario_id() and public.mlf_aprovado()) or public.mlf_admin());
  if not found then
    raise exception 'Esta reserva não pode ser cancelada.';
  end if;
end $$;

create or replace function public.mlf_decidir_reserva(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_admin() then
    raise exception 'Acesso restrito à administração.';
  end if;
  update public.mlf_reservas
     set status = case when p_aprovar then 'aprovada' else 'recusada' end,
         motivo = nullif(btrim(p_motivo), ''), decidido_por = public.mlf_usuario_id()
   where id = p_id and status = 'pendente';
  if not found then
    raise exception 'Esta reserva já foi analisada.';
  end if;
end $$;

create or replace function public.mlf_excluir_meu_cadastro() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mlf_geral() then
    raise exception 'O administrador geral não pode excluir o próprio cadastro.';
  end if;
  delete from public.mlf_usuarios where id = public.mlf_usuario_id() and status <> 'bloqueado';
  if not found then
    raise exception 'Fale com a administração para excluir este cadastro.';
  end if;
end $$;

-- --------------------------------------------------- segurança por linha

alter table public.mlf_documentos alter column enviado_por set default public.mlf_usuario_id();

-- O aplicativo não usa mais o login do Supabase: acessa como anon, e as regras
-- abaixo decidem pelo código da sessão. Quem não tem sessão válida não vê nada.
revoke all on public.mlf_usuarios, public.mlf_documentos, public.mlf_reservas,
              public.mlf_configuracoes, public.mlf_cameras from anon, authenticated;
grant select on public.mlf_usuarios, public.mlf_reservas to anon;
grant select, insert, delete on public.mlf_documentos to anon;
grant select, update on public.mlf_configuracoes to anon;
grant select, insert, update, delete on public.mlf_cameras to anon;

alter policy mlf_moradores_ler on public.mlf_usuarios rename to mlf_usuarios_ler;
alter policy mlf_usuarios_ler on public.mlf_usuarios to anon
  using (id = (select public.mlf_usuario_id()) or (select public.mlf_admin()));
alter policy mlf_reservas_ler on public.mlf_reservas to anon
  using ((morador_id = (select public.mlf_usuario_id()) and (select public.mlf_aprovado()))
         or (select public.mlf_admin()));
alter policy mlf_documentos_ler       on public.mlf_documentos    to anon;
alter policy mlf_documentos_criar     on public.mlf_documentos    to anon;
alter policy mlf_documentos_excluir   on public.mlf_documentos    to anon;
alter policy mlf_configuracoes_ler    on public.mlf_configuracoes to anon;
alter policy mlf_configuracoes_alterar on public.mlf_configuracoes to anon;
alter policy mlf_cameras_ler          on public.mlf_cameras       to anon;
alter policy mlf_cameras_criar        on public.mlf_cameras       to anon;
alter policy mlf_cameras_alterar      on public.mlf_cameras       to anon;
alter policy mlf_cameras_excluir      on public.mlf_cameras       to anon;

drop policy mlf_arquivos_ler on storage.objects;
drop policy mlf_arquivos_enviar on storage.objects;
drop policy mlf_arquivos_excluir on storage.objects;
create policy mlf_arquivos_ler on storage.objects for select to anon
  using (bucket_id = 'mlf-documentos' and (select public.mlf_aprovado()));
create policy mlf_arquivos_enviar on storage.objects for insert to anon
  with check (bucket_id = 'mlf-documentos' and (select public.mlf_admin()));
create policy mlf_arquivos_excluir on storage.objects for delete to anon
  using (bucket_id = 'mlf-documentos' and (select public.mlf_admin()));

-- Fecha todas as funções mlf_ e reabre só as que o aplicativo chama.
do $$
declare
  f record;
begin
  for f in select p.oid::regprocedure as assinatura, p.proname as nome
             from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'mlf\_%'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.assinatura);
    if f.nome not like 'mlf\_int\_%' then
      execute format('grant execute on function %s to anon', f.assinatura);
    end if;
  end loop;
end $$;

commit;

-- Avisa a API do Supabase que as tabelas e funções mudaram.
notify pgrst, 'reload schema';
