import { useState } from 'react';
import { ok, supabase, type Usuario } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, campos, useAcao, vinculos } from '../ui';
import { Moldura } from './Acesso';

/** Campos comuns ao cadastro, à correção e à Gestão. */
export function CamposCadastro({ valor }: { valor?: Usuario }) {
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

function Corrigir({ valor, aoSalvar }: { valor: Usuario; aoSalvar: () => void }) {
  const { recarregar } = useSessao();
  const { ocupado, erro, executar } = useAcao();
  return (
    <Moldura>
      <h1>Corrigir cadastro</h1>
      <p>A administração confere os dados e libera o seu acesso.</p>
      <form onSubmit={async (e) => {
        const c = campos(e);
        const certo = await executar(() => ok(supabase.rpc('mlf_corrigir_cadastro', {
          p_nome: c.nome, p_telefone: c.telefone, p_apartamento: c.apartamento, p_vinculo: c.vinculo,
        })));
        if (certo) { await recarregar(); aoSalvar(); }
      }}>
        <CamposCadastro valor={valor} />
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>Salvar dados</button>
      </form>
      <button className="texto" onClick={aoSalvar}>Voltar</button>
    </Moldura>
  );
}

export function Situacao({ usuario }: { usuario: Usuario }) {
  const { recarregar, sair, erro } = useSessao();
  const [corrigindo, setCorrigindo] = useState(false);
  const [verificando, setVerificando] = useState(false);
  const [verificado, setVerificado] = useState('');
  const verificar = async () => {
    setVerificando(true);
    await recarregar();
    setVerificando(false);
    setVerificado(new Date().toLocaleTimeString('pt-BR'));
  };
  if (corrigindo) return <Corrigir valor={usuario} aoSalvar={() => setCorrigindo(false)} />;
  return (
    <Moldura>
      {usuario.status === 'pendente' ? <>
        <h1>Cadastro em análise</h1>
        <p>{usuario.nome}, apartamento {usuario.apartamento}. Assim que a administração aprovar, seu acesso é liberado aqui.</p>
        <Aviso>{erro}</Aviso>
        {verificado && !erro && !verificando && <Aviso tipo="info">Ainda em análise. Verificado às {verificado}.</Aviso>}
        <button disabled={verificando} onClick={verificar}>{verificando ? 'Verificando…' : 'Verificar de novo'}</button>
        <button className="secundario" onClick={() => setCorrigindo(true)}>Corrigir meus dados</button>
      </> : <>
        <h1>Acesso bloqueado</h1>
        <p>Fale com a administração do condomínio para regularizar o seu acesso.</p>
      </>}
      <button className="texto" onClick={sair}>Sair</button>
    </Moldura>
  );
}
