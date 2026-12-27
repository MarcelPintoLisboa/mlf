import { useState } from 'react';
import { ok, supabase } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Titulo, useAcao, vinculos } from '../ui';
import { FormSenha } from './Acesso';

export default function Perfil() {
  const { usuario, sair } = useSessao();
  const { ocupado, erro, executar } = useAcao();
  const [trocou, setTrocou] = useState(false);
  const u = usuario!;
  const excluir = () => {
    if (!confirm('Excluir seu cadastro e todas as suas reservas? Isso não pode ser desfeito.')) return;
    executar(async () => { await ok(supabase.rpc('mlf_excluir_meu_cadastro')); await sair(); });
  };
  return <>
    <Titulo>Perfil</Titulo>
    <section className="cartao">
      <dl>
        <dt>Nome</dt><dd>{u.nome}</dd>
        <dt>Apartamento</dt><dd>{u.apartamento}</dd>
        <dt>Vínculo</dt><dd>{vinculos[u.vinculo]}</dd>
        <dt>Celular</dt><dd>{u.telefone}</dd>
        <dt>E-mail</dt><dd>{u.email}</dd>
      </dl>
      <p>Para mudar seus dados, fale com a administração.</p>
      <button onClick={sair}>Sair</button>
    </section>
    <details className="cartao">
      <summary>Trocar senha</summary>
      {trocou && <Aviso tipo="ok">Senha alterada. Seus outros aparelhos foram desconectados.</Aviso>}
      <FormSenha aoSalvar={() => setTrocou(true)} />
    </details>
    {u.papel !== 'geral' && <section className="grupo">
      <h2>Excluir cadastro</h2>
      <p>Apaga seu login, seus dados e suas reservas deste sistema. As ocorrências que você registrou continuam no livro do condomínio.</p>
      <Aviso>{erro}</Aviso>
      <button className="secundario perigo" disabled={ocupado} onClick={excluir}>Excluir meu cadastro</button>
    </section>}
  </>;
}
