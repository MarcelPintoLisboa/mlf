import { useCallback, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { ok, supabase, type Configuracao, type Reserva } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, Estado, Selo, Titulo, campos, formatarData, hojeIso, somarDias, useAcao, useDados } from '../ui';

const doisDigitos = (n: number) => String(n).padStart(2, '0');

export default function Salao() {
  const sessao = useSessao();
  const usuario = sessao.usuario!;
  const hoje = hojeIso();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [escolhida, setEscolhida] = useState('');
  const [aviso, setAviso] = useState('');
  const { ocupado, erro: falha, setErro, executar } = useAcao();

  const [ano, numeroMes] = mes.split('-').map(Number);
  const totalDias = new Date(ano, numeroMes, 0).getDate();
  const vazios = new Date(ano, numeroMes - 1, 1).getDay();
  const mudarMes = (n: number) => {
    const d = new Date(ano, numeroMes - 1 + n, 1);
    setMes(`${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}`);
    setEscolhida('');
  };

  const { dados, erro, recarregar } = useDados(useCallback(async () => {
    const [ocupadas, minhas, config] = await Promise.all([
      ok(supabase.rpc('mlf_datas_ocupadas', { p_inicio: `${mes}-01`, p_fim: `${mes}-${doisDigitos(totalDias)}` })),
      ok(supabase.from('mlf_reservas').select('*').eq('morador_id', usuario.id).order('data', { ascending: false })),
      ok(supabase.from('mlf_configuracoes').select('*').single()),
    ]);
    return {
      mes,
      ocupadas: new Map((ocupadas as { data: string; status: string }[]).map((o) => [o.data, o.status])),
      minhas: minhas as Reserva[], config: config as Configuracao,
    };
  }, [mes, totalDias, usuario.id]));

  if (!dados) return <><Titulo>Salão de festas</Titulo><Estado erro={erro} recarregar={recarregar} /></>;
  const { config, minhas } = dados;
  const admin = sessao.pode('gerir_reservas');
  const primeira = admin ? hoje : somarDias(hoje, config.antecedencia_min_dias);
  const ultima = admin ? '9999-12-31' : somarDias(hoje, config.antecedencia_max_dias);
  const pronto = dados.mes === mes; // evita mostrar as datas do mês anterior durante a troca

  const cancelar = async (r: Reserva) => {
    if (!confirm(`Cancelar a reserva de ${formatarData(r.data)}?`)) return;
    if (await executar(() => ok(supabase.rpc('mlf_cancelar_reserva', { p_id: r.id })))) {
      setAviso('Reserva cancelada.'); recarregar();
    }
  };

  return <>
    <Titulo apoio={`Capacidade para ${config.salao_capacidade} pessoas. Uma reserva por dia.`}>Salão de festas</Titulo>
    <Aviso>{erro}</Aviso><Aviso tipo="ok">{aviso}</Aviso>
    <div className="colunas largas">
      <section className="cartao">
        <div className="mes">
          <button className="icone" aria-label="Mês anterior" disabled={mes <= hoje.slice(0, 7)} onClick={() => mudarMes(-1)}><ChevronLeft /></button>
          <h2 aria-live="polite">{formatarData(`${mes}-01`, { month: 'long', year: 'numeric' })}</h2>
          <button className="icone" aria-label="Próximo mês" onClick={() => mudarMes(1)}><ChevronRight /></button>
        </div>
        <div className="calendario" aria-busy={!pronto}>
          {['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((d) => <span key={d} aria-hidden>{d}</span>)}
          {Array.from({ length: totalDias }, (_, i) => {
            const data = `${mes}-${doisDigitos(i + 1)}`;
            const ocupada = pronto ? dados.ocupadas.get(data) : undefined;
            const livre = pronto && !ocupada && data >= primeira && data <= ultima;
            return (
              <button key={data} disabled={!livre} aria-pressed={data === escolhida}
                className={ocupada ?? (livre ? 'livre' : '')}
                style={i === 0 ? { gridColumnStart: vazios + 1 } : undefined}
                aria-label={`${formatarData(data)}, ${ocupada ? 'ocupada' : livre ? 'livre' : 'indisponível'}`}
                onClick={() => { setEscolhida(data); setErro(''); setAviso(''); }}>{i + 1}</button>
            );
          })}
        </div>
        <p className="legenda"><i className="livre" /> Livre <i className="pendente" /> Em análise <i className="aprovada" /> Reservada</p>
      </section>

      <section className="cartao">
        <h2>{escolhida ? formatarData(escolhida, { weekday: 'long', day: 'numeric', month: 'long' }) : 'Escolha uma data livre'}</h2>
        {!escolhida ? <p>{config.exige_aprovacao ? 'A administração confirma cada pedido.' : 'A reserva é confirmada na hora.'}</p> : (
          <form onSubmit={async (e) => {
            const c = campos(e);
            if (await executar(() => ok(supabase.rpc('mlf_reservar', {
              p_data: escolhida, p_convidados: Number(c.convidados), p_observacao: c.observacao,
            })))) {
              setEscolhida('');
              setAviso(config.exige_aprovacao && !admin ? 'Pedido enviado. Acompanhe a resposta aqui.' : 'Reserva confirmada.');
            }
            recarregar();
          }}>
            <Campo rotulo="Número de convidados"><input name="convidados" type="number" inputMode="numeric" min={0} max={config.salao_capacidade} required /></Campo>
            <Campo rotulo="Observação (opcional)"><textarea name="observacao" maxLength={500} rows={3} /></Campo>
            <button disabled={ocupado}>{ocupado ? 'Enviando…' : 'Reservar'}</button>
          </form>
        )}
        <Aviso>{falha}</Aviso>
        {config.salao_regras && <details><summary>Regras de uso</summary><p className="preserva">{config.salao_regras}</p></details>}
      </section>
    </div>

    <section className="grupo">
      <h2>Minhas reservas</h2>
      {!minhas.length && <p>Você ainda não fez reservas.</p>}
      <ul className="lista">{minhas.map((r) => (
        <li key={r.id}>
          <span>{formatarData(r.data)}<small>{r.convidados} convidados{r.motivo && `. ${r.motivo}`}</small></span>
          <Selo status={r.status} />
          {r.data >= hoje && (r.status === 'pendente' || r.status === 'aprovada') &&
            <button className="texto perigo" disabled={ocupado} onClick={() => cancelar(r)}>Cancelar</button>}
        </li>
      ))}</ul>
    </section>
  </>;
}
