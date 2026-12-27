-- Cadastro e edição de usuários pela Gestão, e definição do administrador geral.
-- Execute depois de 20261227120000_mlf_acesso_proprio.sql. Pode ser repetido sem problema.

begin;

-- Só pelo SQL Editor: cria ou recupera o administrador geral e devolve uma senha provisória.
--   select public.mlf_int_definir_geral('email@exemplo.com');
create or replace function public.mlf_int_definir_geral(p_email text) returns text
language plpgsql set search_path = '' as $$
declare
  v_id    uuid;
  v_senha text := encode(extensions.gen_random_bytes(5), 'hex');
begin
  -- Só existe um: o anterior, se for outra pessoa, continua como administrador comum.
  update public.mlf_usuarios set papel = 'admin'
   where papel = 'geral' and lower(email) <> lower(btrim(p_email));
  insert into public.mlf_usuarios (nome, telefone, apartamento, vinculo, email, papel, status, trocar_senha)
  values ('Administrador Geral', '00000000', 'ADM', 'proprietario', lower(btrim(p_email)), 'geral', 'aprovado', true)
  on conflict (lower(email)) do update set papel = 'geral', status = 'aprovado', trocar_senha = true
  returning id into v_id;
  perform public.mlf_int_gravar_senha(v_id, v_senha);
  delete from public.mlf_sessoes where usuario_id = v_id;
  return v_senha;
end $$;

-- A administração cadastra alguém já aprovado. Devolve a senha provisória.
create or replace function public.mlf_criar_usuario(
  p_nome text, p_telefone text, p_apartamento text, p_vinculo text, p_email text, p_papel text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid;
  v_senha text := encode(extensions.gen_random_bytes(5), 'hex');
begin
  if not public.mlf_admin() then
    raise exception 'Acesso restrito à administração.';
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

-- Cada administrador também pode corrigir os próprios dados.
create or replace function public.mlf_editar_usuario(
  p_id uuid, p_nome text, p_telefone text, p_apartamento text, p_vinculo text, p_email text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mlf_admin() or p_id is distinct from public.mlf_usuario_id() then
    perform public.mlf_int_exigir_gestao(p_id);
  end if;
  update public.mlf_usuarios
     set nome = btrim(p_nome), telefone = btrim(p_telefone), apartamento = upper(btrim(p_apartamento)),
         vinculo = p_vinculo, email = lower(btrim(p_email))
   where id = p_id;
exception when unique_violation then
  raise exception 'Este e-mail já está cadastrado.';
end $$;

revoke execute on function public.mlf_int_definir_geral(text) from public, anon, authenticated;
revoke execute on function public.mlf_criar_usuario(text, text, text, text, text, text),
  public.mlf_editar_usuario(uuid, text, text, text, text, text) from public, authenticated;
grant execute on function public.mlf_criar_usuario(text, text, text, text, text, text),
  public.mlf_editar_usuario(uuid, text, text, text, text, text) to anon;

commit;

notify pgrst, 'reload schema';
