import { useState } from 'react';
import { ok, supabase, type Festa } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, Estado, Titulo, campos, formatarData, hojeIso, useAcao, useDados } from '../ui';

const carregar = async () => await ok(supabase.from('mlf_festas').select('*').order('data')) as Festa[];
const reais = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dominio = (url: string) => { try { return new URL(url).hostname; } catch { return ''; } };

function FormFesta({ valor, aoSalvar, aoCancelar }: { valor?: Festa; aoSalvar: () => void; aoCancelar?: () => void }) {
  const { ocupado, erro, setErro, executar } = useAcao();
  return (
    <form onSubmit={async (e) => {
      const form = e.currentTarget;
      const c = campos(e);
      if (c.pagar_ate && c.pagar_ate > c.data) return setErro('O prazo de pagamento precisa ser até o dia da festa.');
      const dados = {
        titulo: c.titulo.trim(), data: c.data, horario: c.horario || null, local: c.local.trim() || null,
        descricao: c.descricao.trim() || null, valor: c.valor ? Number(c.valor) : null,
        link_pagamento: c.link_pagamento.trim() || null, pagar_ate: c.pagar_ate || null, publicada: c.publicada === 'on',
      };
      const tabela = supabase.from('mlf_festas');
      if (await executar(() => ok(valor ? tabela.update(dados).eq('id', valor.id) : tabela.insert(dados)))) {
        if (!valor) form.reset();
        aoSalvar();
      }
    }}>
      <Campo rotulo="Nome da festa"><input name="titulo" minLength={3} maxLength={120} defaultValue={valor?.titulo} required /></Campo>
      <div className="lado-a-lado">
        <Campo rotulo="Data"><input name="data" type="date" defaultValue={valor?.data} required /></Campo>
        <Campo rotulo="Horário (opcional)"><input name="horario" type="time" defaultValue={valor?.horario?.slice(0, 5)} /></Campo>
        <Campo rotulo="Local"><input name="local" maxLength={120} defaultValue={valor ? valor.local ?? '' : 'Salão de festas'} /></Campo>
      </div>
      <Campo rotulo="Descrição (opcional)"><textarea name="descricao" rows={4} maxLength={2000} defaultValue={valor?.descricao ?? ''} /></Campo>
      <div className="lado-a-lado">
        <Campo rotulo="Valor por pessoa (R$)"><input name="valor" type="number" inputMode="decimal" min={0} max={99999} step="0.01" defaultValue={valor?.valor ?? ''} /></Campo>
        <Campo rotulo="Pagar até (opcional)"><input name="pagar_ate" type="date" defaultValue={valor?.pagar_ate ?? ''} /></Campo>
      </div>
      <Campo rotulo="Link de pagamento" dica="Cole o link gerado no seu banco ou serviço de pagamento. Precisa começar com https://.">
        <input name="link_pagamento" type="url" pattern="https://.+" maxLength={1000} defaultValue={valor?.link_pagamento ?? ''} />
      </Campo>
      <label className="marcar"><input name="publicada" type="checkbox" defaultChecked={valor?.publicada ?? true} /> Mostrar aos moradores</label>
      <Aviso>{erro}</Aviso>
      <div className="acoes">
        <button disabled={ocupado}>{valor ? 'Salvar festa' : 'Cadastrar festa'}</button>
        {aoCancelar && <button type="button" className="texto" onClick={aoCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

function Pagamento({ festa }: { festa: Festa }) {
  const hoje = hojeIso();
  if (festa.data < hoje) return null;
  if (festa.pagar_ate && festa.pagar_ate < hoje) return <p>O prazo de pagamento terminou em {formatarData(festa.pagar_ate)}.</p>;
  if (!festa.link_pagamento) return festa.valor ? <p>O link de pagamento ainda não foi divulgado.</p> : null;
  return (
    <div>
      <a className="botao" href={festa.link_pagamento} target="_blank" rel="noopener noreferrer">Pagar</a>
      <small>Abre o site {dominio(festa.link_pagamento)}{festa.pagar_ate && `. Pague até ${formatarData(festa.pagar_ate)}`}</small>
    </div>
  );
}

export default function Festas() {
  const gere = useSessao().pode('gerir_festas');
  const { dados, erro, recarregar } = useDados(carregar);
  const [editando, setEditando] = useState('');
  const acao = useAcao();
  const hoje = hojeIso();

  const excluir = async (f: Festa) => {
    if (!confirm(`Excluir a festa "${f.titulo}"?`)) return;
    if (await acao.executar(() => ok(supabase.from('mlf_festas').delete().eq('id', f.id)))) recarregar();
  };
  const cartao = (f: Festa) => (
    <article key={f.id} className="cartao festa">
      {editando === f.id
        ? <FormFesta valor={f} aoCancelar={() => setEditando('')} aoSalvar={() => { setEditando(''); recarregar(); }} />
        : <>
          <div>
            <h2>{f.titulo}{!f.publicada && ' (oculta)'}</h2>
            <small>{formatarData(f.data, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{f.horario && `, ${f.horario.slice(0, 5)}`}{f.local && `. ${f.local}`}</small>
          </div>
          {f.descricao && <p className="preserva">{f.descricao}</p>}
          {f.valor !== null && <p>{Number(f.valor) ? <><span className="valor">{reais(f.valor)}</span> por pessoa</> : 'Entrada gratuita'}</p>}
          <Pagamento festa={f} />
          {gere && <div className="acoes">
            <button className="texto" onClick={() => setEditando(f.id)}>Editar</button>
            <button className="texto perigo" disabled={acao.ocupado} onClick={() => excluir(f)}>Excluir</button>
          </div>}
        </>}
    </article>
  );
  const proximas = dados?.filter((f) => f.data >= hoje), passadas = dados?.filter((f) => f.data < hoje).reverse();

  return <>
    <Titulo apoio="Festas do condomínio e pagamento da participação.">Festas</Titulo>
    {gere && <details className="cartao"><summary>Cadastrar festa</summary><FormFesta aoSalvar={recarregar} /></details>}
    <Aviso>{acao.erro}</Aviso>
    {!proximas ? <Estado erro={erro} recarregar={recarregar} /> : <>
      {proximas.length ? <div className="colunas largas">{proximas.map(cartao)}</div> : <p>Nenhuma festa marcada no momento.</p>}
      {passadas!.length > 0 && <section className="grupo"><h2>Festas anteriores</h2><div className="colunas largas">{passadas!.map(cartao)}</div></section>}
    </>}
  </>;
}
