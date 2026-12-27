import { ok, supabase } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Titulo, useAcao, vinculos } from '../ui';

export default function Perfil() {
  const { morador } = useSessao();
  const { ocupado, erro, executar } = useAcao();
  const m = morador!;
  const sair = () => supabase.auth.signOut({ scope: 'local' });
  const excluir = () => {
    if (!confirm('Excluir seu cadastro e todas as suas reservas? Isso não pode ser desfeito.')) return;
    executar(async () => {
      await ok(supabase.rpc('mlf_excluir_meu_cadastro'));
      await ok(supabase.auth.updateUser({ data: { mlf: null } })); // evita recadastro automático
      await sair();
    });
  };
  return <>
    <Titulo>Perfil</Titulo>
    <section className="cartao">
      <dl>
        <dt>Nome</dt><dd>{m.nome}</dd>
        <dt>Apartamento</dt><dd>{m.apartamento}</dd>
        <dt>Vínculo</dt><dd>{vinculos[m.vinculo]}</dd>
        <dt>Celular</dt><dd>{m.telefone}</dd>
        <dt>E-mail</dt><dd>{m.email}</dd>
      </dl>
      <p>Para mudar seus dados, fale com a administração.</p>
      <button onClick={sair}>Sair</button>
    </section>
    <section className="grupo">
      <h2>Excluir cadastro</h2>
      <p>Remove seus dados e suas reservas deste sistema.</p>
      <Aviso>{erro}</Aviso>
      <button className="secundario perigo" disabled={ocupado} onClick={excluir}>Excluir meu cadastro</button>
    </section>
  </>;
}
