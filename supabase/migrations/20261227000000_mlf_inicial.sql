-- Condomínio Morada Larga do Feitosa (MLF)
-- Tudo o que este script cria usa o prefixo mlf_. Ele não altera tabelas de
-- outros sistemas e não cria gatilhos em auth.users, que é compartilhada.

begin;

-- ---------------------------------------------------------------- tabelas

create table public.mlf_moradores (
  id            uuid primary key references auth.users (id) on delete cascade,
  nome          text not null check (char_length(btrim(nome)) between 3 and 120),
  telefone      text not null check (char_length(btrim(telefone)) between 8 and 20),
  apartamento   text not null check (char_length(btrim(apartamento)) between 1 and 10),
  vinculo       text not null check (vinculo in ('proprietario', 'inquilino', 'dependente')),
  papel         text not null default 'morador' check (papel in ('morador', 'admin')),
  status        text not null default 'pendente' check (status in ('pendente', 'aprovado', 'bloqueado')),
  email         text not null,
  criado_em     timestamptz not null default now()
);
create index mlf_moradores_status_idx on public.mlf_moradores (status);

create table public.mlf_documentos (
  id              uuid primary key default gen_random_uuid(),
  tipo            text not null check (tipo in ('regimento', 'ata', 'outro')),
  titulo          text not null check (char_length(btrim(titulo)) between 3 and 200),
  data_documento  date not null,
  caminho         text not null unique,
  enviado_por     uuid default auth.uid() references public.mlf_moradores (id) on delete set null,
  criado_em       timestamptz not null default now()
);
create index mlf_documentos_tipo_data_idx on public.mlf_documentos (tipo, data_documento desc);

create table public.mlf_reservas (
  id              uuid primary key default gen_random_uuid(),
  morador_id      uuid not null references public.mlf_moradores (id) on delete cascade,
  apartamento     text not null,
  data            date not null,
  convidados      integer not null default 0 check (convidados >= 0),
  observacao      text check (char_length(observacao) <= 500),
  status          text not null default 'pendente'
                  check (status in ('pendente', 'aprovada', 'recusada', 'cancelada')),
  motivo          text check (char_length(motivo) <= 500),
  decidido_por    uuid references public.mlf_moradores (id) on delete set null,
  criado_em       timestamptz not null default now()
);
-- Garante no próprio banco que o salão só tem uma reserva ativa por dia.
create unique index mlf_reservas_dia_unico on public.mlf_reservas (data)
  where status in ('pendente', 'aprovada');
create index mlf_reservas_morador_idx on public.mlf_reservas (morador_id);

create table public.mlf_configuracoes (
  id                      integer primary key default 1 check (id = 1),
  salao_capacidade        integer not null default 50 check (salao_capacidade > 0),
  salao_regras            text not null default '',
  antecedencia_min_dias   integer not null default 2 check (antecedencia_min_dias >= 0),
  antecedencia_max_dias   integer not null default 90,
  max_reservas_ativas     integer not null default 1 check (max_reservas_ativas > 0),
  exige_aprovacao         boolean not null default true,
  check (antecedencia_max_dias >= antecedencia_min_dias)
);
insert into public.mlf_configuracoes (id) values (1);

create table public.mlf_cameras (
  id        uuid primary key default gen_random_uuid(),
  nome      text not null check (char_length(btrim(nome)) between 2 and 80),
  tipo      text not null default 'hls' check (tipo in ('hls', 'pagina')),
  url       text not null check (url ~* '^https://'),
  usuario   text,
  senha     text,
  ativa     boolean not null default true,
  criado_em timestamptz not null default now()
);

-- ---------------------------------------------------- funções de permissão

create function public.mlf_aprovado() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mlf_moradores
                 where id = auth.uid() and status = 'aprovado');
$$;

create function public.mlf_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.mlf_moradores
                 where id = auth.uid() and status = 'aprovado' and papel = 'admin');
$$;

-- Data de hoje no fuso de Maceió.
create function public.mlf_hoje() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Maceio')::date;
$$;

-- --------------------------------------------------------------- operações

-- Cadastro do morador. Entra sempre como pendente; pode ser corrigido
-- pelo próprio morador enquanto a administração não o aprovar.
create function public.mlf_cadastrar(
  p_nome text, p_telefone text, p_apartamento text, p_vinculo text
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text;
begin
  select email into v_email from auth.users where id = auth.uid();
  if v_email is null then
    raise exception 'Faça login para se cadastrar.';
  end if;

  insert into public.mlf_moradores as m (id, nome, telefone, apartamento, vinculo, email)
  values (auth.uid(), btrim(p_nome), btrim(p_telefone), upper(btrim(p_apartamento)), p_vinculo, v_email)
  on conflict (id) do update
    set nome = excluded.nome, telefone = excluded.telefone,
        apartamento = excluded.apartamento, vinculo = excluded.vinculo
    where m.status = 'pendente';
  if not found then
    raise exception 'Seu cadastro já foi analisado. Fale com a administração para alterá-lo.';
  end if;
end $$;

create function public.mlf_atualizar_morador(
  p_id uuid, p_status text, p_papel text, p_apartamento text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_admin() then
    raise exception 'Acesso restrito à administração.';
  end if;
  if p_id = auth.uid() and (p_status <> 'aprovado' or p_papel <> 'admin') then
    raise exception 'Você não pode remover o seu próprio acesso de administrador.';
  end if;
  update public.mlf_moradores
     set status = p_status, papel = p_papel, apartamento = upper(btrim(p_apartamento))
   where id = p_id;
  if not found then
    raise exception 'Morador não encontrado.';
  end if;
end $$;

create function public.mlf_reservar(
  p_data date, p_convidados integer, p_observacao text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_morador public.mlf_moradores;
  v_cfg     public.mlf_configuracoes;
  v_ativas  integer;
  v_id      uuid;
begin
  select * into v_morador from public.mlf_moradores
   where id = auth.uid() and status = 'aprovado';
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

  if v_morador.papel <> 'admin' then
    if p_data < public.mlf_hoje() + v_cfg.antecedencia_min_dias then
      raise exception 'Reserve com pelo menos % dia(s) de antecedência.', v_cfg.antecedencia_min_dias;
    end if;
    if p_data > public.mlf_hoje() + v_cfg.antecedencia_max_dias then
      raise exception 'Reservas podem ser feitas com até % dias de antecedência.', v_cfg.antecedencia_max_dias;
    end if;
    -- O limite vale por apartamento; a trava evita dois pedidos simultâneos.
    perform pg_advisory_xact_lock(hashtext('mlf_reserva:' || v_morador.apartamento));
    select count(*) into v_ativas from public.mlf_reservas
     where apartamento = v_morador.apartamento
       and status in ('pendente', 'aprovada') and data >= public.mlf_hoje();
    if v_ativas >= v_cfg.max_reservas_ativas then
      raise exception 'Seu apartamento já atingiu o limite de % reserva(s) ativa(s).', v_cfg.max_reservas_ativas;
    end if;
  end if;

  insert into public.mlf_reservas (morador_id, apartamento, data, convidados, observacao, status)
  values (v_morador.id, v_morador.apartamento, p_data, p_convidados, nullif(btrim(p_observacao), ''),
          case when v_cfg.exige_aprovacao and v_morador.papel <> 'admin' then 'pendente' else 'aprovada' end)
  returning id into v_id;
  return v_id;
exception when unique_violation then
  raise exception 'Esta data já está reservada.';
end $$;

create function public.mlf_cancelar_reserva(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.mlf_reservas set status = 'cancelada'
   where id = p_id and status in ('pendente', 'aprovada') and data >= public.mlf_hoje()
     and ((morador_id = auth.uid() and public.mlf_aprovado()) or public.mlf_admin());
  if not found then
    raise exception 'Esta reserva não pode ser cancelada.';
  end if;
end $$;

create function public.mlf_decidir_reserva(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_admin() then
    raise exception 'Acesso restrito à administração.';
  end if;
  update public.mlf_reservas
     set status = case when p_aprovar then 'aprovada' else 'recusada' end,
         motivo = nullif(btrim(p_motivo), ''), decidido_por = auth.uid()
   where id = p_id and status = 'pendente';
  if not found then
    raise exception 'Esta reserva já foi analisada.';
  end if;
end $$;

-- Mostra só as datas ocupadas, sem revelar quem reservou.
create function public.mlf_datas_ocupadas(p_inicio date, p_fim date)
returns table (data date, status text)
language sql stable security definer set search_path = '' as $$
  select r.data, r.status from public.mlf_reservas r
   where public.mlf_aprovado() and r.data between p_inicio and p_fim
     and r.status in ('pendente', 'aprovada');
$$;

-- Remove os dados do morador neste sistema. O login em auth.users é
-- compartilhado com outros sistemas do projeto e por isso é preservado.
create function public.mlf_excluir_meu_cadastro() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.mlf_admin() and (select count(*) from public.mlf_moradores
                             where papel = 'admin' and status = 'aprovado') = 1 then
    raise exception 'Nomeie outro administrador antes de excluir o seu cadastro.';
  end if;
  delete from public.mlf_moradores where id = auth.uid() and status <> 'bloqueado';
  if not found then
    raise exception 'Fale com a administração para excluir este cadastro.';
  end if;
end $$;

-- --------------------------------------------------- segurança por linha

alter table public.mlf_moradores     enable row level security;
alter table public.mlf_documentos    enable row level security;
alter table public.mlf_reservas      enable row level security;
alter table public.mlf_configuracoes enable row level security;
alter table public.mlf_cameras       enable row level security;

revoke all on public.mlf_moradores, public.mlf_documentos, public.mlf_reservas,
              public.mlf_configuracoes, public.mlf_cameras from anon, authenticated;
grant select on public.mlf_moradores, public.mlf_reservas to authenticated;
grant select, insert, delete on public.mlf_documentos to authenticated;
grant select, update on public.mlf_configuracoes to authenticated;
grant select, insert, update, delete on public.mlf_cameras to authenticated;

create policy mlf_moradores_ler on public.mlf_moradores for select to authenticated
  using (id = (select auth.uid()) or (select public.mlf_admin()));

create policy mlf_reservas_ler on public.mlf_reservas for select to authenticated
  using ((morador_id = (select auth.uid()) and (select public.mlf_aprovado()))
         or (select public.mlf_admin()));

create policy mlf_documentos_ler on public.mlf_documentos for select to authenticated
  using ((select public.mlf_aprovado()));
create policy mlf_documentos_criar on public.mlf_documentos for insert to authenticated
  with check ((select public.mlf_admin()));
create policy mlf_documentos_excluir on public.mlf_documentos for delete to authenticated
  using ((select public.mlf_admin()));

create policy mlf_configuracoes_ler on public.mlf_configuracoes for select to authenticated
  using ((select public.mlf_aprovado()));
create policy mlf_configuracoes_alterar on public.mlf_configuracoes for update to authenticated
  using ((select public.mlf_admin())) with check ((select public.mlf_admin()));

create policy mlf_cameras_ler on public.mlf_cameras for select to authenticated
  using ((ativa and (select public.mlf_aprovado())) or (select public.mlf_admin()));
create policy mlf_cameras_criar on public.mlf_cameras for insert to authenticated
  with check ((select public.mlf_admin()));
create policy mlf_cameras_alterar on public.mlf_cameras for update to authenticated
  using ((select public.mlf_admin())) with check ((select public.mlf_admin()));
create policy mlf_cameras_excluir on public.mlf_cameras for delete to authenticated
  using ((select public.mlf_admin()));

revoke execute on function
  public.mlf_aprovado(), public.mlf_admin(), public.mlf_hoje(),
  public.mlf_cadastrar(text, text, text, text),
  public.mlf_atualizar_morador(uuid, text, text, text),
  public.mlf_reservar(date, integer, text), public.mlf_cancelar_reserva(uuid),
  public.mlf_decidir_reserva(uuid, boolean, text),
  public.mlf_datas_ocupadas(date, date), public.mlf_excluir_meu_cadastro()
  from public, anon;
grant execute on function
  public.mlf_aprovado(), public.mlf_admin(), public.mlf_hoje(),
  public.mlf_cadastrar(text, text, text, text),
  public.mlf_atualizar_morador(uuid, text, text, text),
  public.mlf_reservar(date, integer, text), public.mlf_cancelar_reserva(uuid),
  public.mlf_decidir_reserva(uuid, boolean, text),
  public.mlf_datas_ocupadas(date, date), public.mlf_excluir_meu_cadastro()
  to authenticated;

-- ----------------------------------------- arquivos (bucket privado, PDF)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mlf-documentos', 'mlf-documentos', false, 20971520, array['application/pdf']);

create policy mlf_arquivos_ler on storage.objects for select to authenticated
  using (bucket_id = 'mlf-documentos' and (select public.mlf_aprovado()));
create policy mlf_arquivos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'mlf-documentos' and (select public.mlf_admin()));
create policy mlf_arquivos_excluir on storage.objects for delete to authenticated
  using (bucket_id = 'mlf-documentos' and (select public.mlf_admin()));

commit;
