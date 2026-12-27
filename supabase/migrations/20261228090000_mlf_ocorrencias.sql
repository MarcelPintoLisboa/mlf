-- Livro de ocorrências, com fotos, áudios e vídeos como prova.
-- Execute depois de 20261227200000_mlf_excluir_usuario.sql. Pode ser repetido sem problema.
-- (Depois deste, não execute de novo o arquivo ..._mlf_niveis_festas.sql.)

begin;

-- ------------------------------------------------------------ permissões

alter table public.mlf_permissoes drop constraint if exists mlf_permissoes_validas;
alter table public.mlf_permissoes add constraint mlf_permissoes_validas check (
  permissao in ('ver_documentos', 'reservar', 'ver_camera', 'ver_festas', 'registrar_ocorrencia')
  or (nivel = 'admin' and permissao in
      ('publicar_documentos', 'gerir_reservas', 'gerir_usuarios', 'gerir_cameras', 'gerir_festas',
       'gerir_ocorrencias')));

-- Só na primeira execução, para não refazer o que a administração desmarcar depois.
insert into public.mlf_permissoes (nivel, permissao)
select v.nivel, v.permissao
from (values ('proprietario', 'registrar_ocorrencia'), ('inquilino', 'registrar_ocorrencia'),
             ('dependente', 'registrar_ocorrencia'), ('admin', 'registrar_ocorrencia'),
             ('admin', 'gerir_ocorrencias')) v (nivel, permissao)
where to_regclass('public.mlf_ocorrencias') is null
on conflict do nothing;

create or replace function public.mlf_minhas_permissoes() returns setof text
language sql stable security definer set search_path = '' as $$
  select p from unnest(array['ver_documentos', 'reservar', 'ver_camera', 'ver_festas', 'registrar_ocorrencia',
                             'publicar_documentos', 'gerir_reservas', 'gerir_usuarios', 'gerir_cameras',
                             'gerir_festas', 'gerir_ocorrencias']) p
   where public.mlf_pode(p);
$$;

-- --------------------------------------------------------------- tabelas

-- Guarda os dados de contato do momento do registro. O livro é um registro do
-- condomínio: a ocorrência permanece mesmo que o usuário seja excluído.
create table if not exists public.mlf_ocorrencias (
  id             uuid primary key default gen_random_uuid(),
  numero         bigint generated always as identity unique,
  usuario_id     uuid references public.mlf_usuarios (id) on delete set null,
  nome           text not null,
  apartamento    text not null,
  telefone       text not null,
  email          text not null,
  descricao      text not null check (char_length(btrim(descricao)) between 10 and 4000),
  status         text not null default 'aberta' check (status in ('aberta', 'em_andamento', 'resolvida')),
  resposta       text check (char_length(resposta) <= 2000),
  respondido_em  timestamptz,
  criado_em      timestamptz not null default now()
);
create index if not exists mlf_ocorrencias_usuario_idx on public.mlf_ocorrencias (usuario_id, criado_em desc);
create index if not exists mlf_ocorrencias_status_idx on public.mlf_ocorrencias (status);

create table if not exists public.mlf_ocorrencia_anexos (
  caminho        text primary key,
  ocorrencia_id  uuid not null references public.mlf_ocorrencias (id) on delete cascade,
  nome           text not null check (char_length(nome) between 1 and 200)
);
create index if not exists mlf_ocorrencia_anexos_idx on public.mlf_ocorrencia_anexos (ocorrencia_id);

alter table public.mlf_ocorrencias       enable row level security;
alter table public.mlf_ocorrencia_anexos enable row level security;
revoke all on public.mlf_ocorrencias, public.mlf_ocorrencia_anexos from anon, authenticated;
grant select on public.mlf_ocorrencias, public.mlf_ocorrencia_anexos to anon;

drop policy if exists mlf_ocorrencias_ler on public.mlf_ocorrencias;
create policy mlf_ocorrencias_ler on public.mlf_ocorrencias for select to anon
  using ((usuario_id = (select public.mlf_usuario_id()) and (select public.mlf_aprovado()))
         or (select public.mlf_pode('gerir_ocorrencias')));
-- Vê os anexos quem vê a ocorrência.
drop policy if exists mlf_ocorrencia_anexos_ler on public.mlf_ocorrencia_anexos;
create policy mlf_ocorrencia_anexos_ler on public.mlf_ocorrencia_anexos for select to anon
  using (exists (select 1 from public.mlf_ocorrencias o where o.id = ocorrencia_id));

-- --------------------------------------------------------------- operações

-- p_anexos: [{"caminho": "<id do usuário>/<arquivo>", "nome": "foto.jpg"}], já enviados ao bucket.
create or replace function public.mlf_registrar_ocorrencia(p_descricao text, p_anexos jsonb default '[]')
returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_usuario public.mlf_usuarios;
  v_id      uuid;
  v_numero  bigint;
begin
  if not public.mlf_pode('registrar_ocorrencia') then
    raise exception 'Seu nível não permite registrar ocorrências.';
  end if;
  if char_length(btrim(coalesce(p_descricao, ''))) not between 10 and 4000 then
    raise exception 'Descreva a ocorrência com pelo menos 10 caracteres.';
  end if;
  select * into v_usuario from public.mlf_usuarios where id = public.mlf_usuario_id() for update;
  if jsonb_typeof(p_anexos) is distinct from 'array' or jsonb_array_length(p_anexos) > 5 then
    raise exception 'Envie até 5 arquivos por ocorrência.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_anexos) a
             where split_part(coalesce(a ->> 'caminho', ''), '/', 1) <> v_usuario.id::text) then
    raise exception 'Arquivo inválido.';
  end if;
  if (select count(*) from public.mlf_ocorrencias
      where usuario_id = v_usuario.id and criado_em > now() - interval '1 day') >= 10 then
    raise exception 'Você já registrou 10 ocorrências nas últimas 24 horas. Fale com a administração.';
  end if;

  insert into public.mlf_ocorrencias (usuario_id, nome, apartamento, telefone, email, descricao)
  values (v_usuario.id, v_usuario.nome, v_usuario.apartamento, v_usuario.telefone, v_usuario.email, btrim(p_descricao))
  returning id, numero into v_id, v_numero;
  insert into public.mlf_ocorrencia_anexos (caminho, ocorrencia_id, nome)
  select a ->> 'caminho', v_id, left(coalesce(nullif(a ->> 'nome', ''), 'arquivo'), 200)
  from jsonb_array_elements(p_anexos) a;
  return v_numero;
end $$;

create or replace function public.mlf_responder_ocorrencia(p_id uuid, p_status text, p_resposta text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_pode('gerir_ocorrencias') then
    raise exception 'Seu nível não permite responder ocorrências.';
  end if;
  update public.mlf_ocorrencias
     set status = p_status, resposta = nullif(btrim(p_resposta), ''), respondido_em = now()
   where id = p_id;
  if not found then
    raise exception 'Ocorrência não encontrada.';
  end if;
end $$;

-- Arquivo enviado, mas ainda não ligado a uma ocorrência (envio interrompido).
create or replace function public.mlf_anexo_solto(p_caminho text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.mlf_ocorrencia_anexos where caminho = p_caminho);
$$;

revoke execute on function public.mlf_registrar_ocorrencia(text, jsonb),
  public.mlf_responder_ocorrencia(uuid, text, text), public.mlf_anexo_solto(text) from public, authenticated;
grant execute on function public.mlf_registrar_ocorrencia(text, jsonb),
  public.mlf_responder_ocorrencia(uuid, text, text), public.mlf_anexo_solto(text) to anon;

-- ------------------------------------------------------ arquivos (privado)

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mlf-ocorrencias', 'mlf-ocorrencias', false, 52428800,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', 'audio/*', 'video/*'])
on conflict (id) do nothing;

-- Cada morador só envia para a própria pasta e não apaga prova já registrada.
drop policy if exists mlf_provas_ler on storage.objects;
drop policy if exists mlf_provas_enviar on storage.objects;
drop policy if exists mlf_provas_descartar on storage.objects;
create policy mlf_provas_ler on storage.objects for select to anon
  using (bucket_id = 'mlf-ocorrencias'
         and ((split_part(name, '/', 1) = (select public.mlf_usuario_id())::text and (select public.mlf_aprovado()))
              or (select public.mlf_pode('gerir_ocorrencias'))));
create policy mlf_provas_enviar on storage.objects for insert to anon
  with check (bucket_id = 'mlf-ocorrencias' and split_part(name, '/', 1) = (select public.mlf_usuario_id())::text
              and (select public.mlf_pode('registrar_ocorrencia')));
create policy mlf_provas_descartar on storage.objects for delete to anon
  using (bucket_id = 'mlf-ocorrencias' and split_part(name, '/', 1) = (select public.mlf_usuario_id())::text
         and public.mlf_anexo_solto(name));

commit;

notify pgrst, 'reload schema';
