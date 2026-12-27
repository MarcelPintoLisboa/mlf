-- Exclusão de usuários pela Gestão. Apaga também a senha, as sessões e as reservas.
-- Execute depois de 20261227180000_mlf_niveis_festas.sql. Pode ser repetido sem problema.

create or replace function public.mlf_excluir_usuario(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.mlf_int_exigir_gestao(p_id);
  delete from public.mlf_usuarios where id = p_id;
end $$;

revoke execute on function public.mlf_excluir_usuario(uuid) from public, authenticated;
grant execute on function public.mlf_excluir_usuario(uuid) to anon;

notify pgrst, 'reload schema';
