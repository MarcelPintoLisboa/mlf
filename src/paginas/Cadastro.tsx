import { useState } from 'react';
import { ok, supabase, type Morador } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, campos, useAcao, vinculos } from '../ui';
import { Moldura } from './Acesso';

export function CamposCadastro({ valor }: { valor?: Morador }) {
  return <>
    <Campo rotulo="Nome completo"><input name="nome" autoComplete="name" minLength={3} maxLength={120} defaultValue={valor?.nome} required /></Campo>
    <Campo rotulo="Celular com DDD"><input name="telefone" type="tel" autoComplete="tel" minLength={8} maxLength={20} defaultValue={valor?.telefone} required /></Campo>
    <div className="lado-a-lado">
      <Campo rotulo="Apartamento"><input name="apartamento" maxLength={10} defaultValue={valor?.apartamento} required /></Campo>
      <Campo rotulo="Você é">
        <select name="vinculo" defaultValue={valor?.vinculo ?? 'proprietario'}>
          {Object.entries(vinculos).map(([v, nome]) => <option key={v} value={v}>{nome}</option>)}
        </select>
      </Campo>
    </div>
  </>;
}

const Sair = () => (
  <button className="texto" onClick={() => supabase.auth.signOut({ scope: 'local' })}>Sair</button>
);

/** Para quem já tem login, mas ainda não se cadastrou no condomínio, ou precisa corrigir os dados. */
export function Cadastro({ valor, aoSalvar }: { valor?: Morador; aoSalvar?: () => void }) {
  const { recarregar } = useSessao();
  const { ocupado, erro, executar } = useAcao();
  return (
    <Moldura>
      <h1>{valor ? 'Corrigir cadastro' : 'Complete seu cadastro'}</h1>
      <p>A administração confere os dados e libera o seu acesso.</p>
      <form onSubmit={async (e) => {
        const c = campos(e);
        const certo = await executar(() => ok(supabase.rpc('mlf_cadastrar', {
          p_nome: c.nome, p_telefone: c.telefone, p_apartamento: c.apartamento, p_vinculo: c.vinculo,
        })));
        if (certo) { await recarregar(); aoSalvar?.(); }
      }}>
        <CamposCadastro valor={valor} />
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>Enviar cadastro</button>
      </form>
      <Sair />
    </Moldura>
  );
}

export function Situacao({ morador }: { morador: Morador }) {
  const { recarregar, erro } = useSessao();
  const [corrigindo, setCorrigindo] = useState(false);
  if (corrigindo) return <Cadastro valor={morador} aoSalvar={() => setCorrigindo(false)} />;
  return (
    <Moldura>
      {morador.status === 'pendente' ? <>
        <h1>Cadastro em análise</h1>
        <p>{morador.nome}, apartamento {morador.apartamento}. Assim que a administração aprovar, seu acesso é liberado aqui.</p>
        <Aviso>{erro}</Aviso>
        <button onClick={recarregar}>Verificar de novo</button>
        <button className="secundario" onClick={() => setCorrigindo(true)}>Corrigir meus dados</button>
      </> : <>
        <h1>Acesso bloqueado</h1>
        <p>Fale com a administração do condomínio para regularizar o seu acesso.</p>
      </>}
      <Sair />
    </Moldura>
  );
}
