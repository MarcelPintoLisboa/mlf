import { useState } from 'react';
import { ok, supabase, type Camera, type Configuracao, type Usuario, type Reserva } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, Estado, Selo, Titulo, campos, formatarData, hojeIso, useAcao, useDados, vinculos } from '../ui';

const carregarMoradores = async () =>
  await ok(supabase.from('mlf_usuarios').select('*').order('nome')) as Usuario[];

function Moradores() {
  const eu = useSessao().usuario!;
  const [provisoria, setProvisoria] = useState<{ nome: string; senha: string }>();
  const { dados, erro, recarregar } = useDados(carregarMoradores);
  const [busca, setBusca] = useState('');
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;

  const salvar = async (m: Usuario, mudanca: Partial<Usuario>) => {
    const n = { ...m, ...mudanca };
    if (await executar(() => ok(supabase.rpc('mlf_atualizar_usuario', {
      p_id: m.id, p_status: n.status, p_papel: n.papel, p_apartamento: n.apartamento,
    })))) recarregar();
  };
  const novaSenha = async (m: Usuario) => {
    if (!confirm(`Gerar uma senha provisória para ${m.nome}? A senha atual deixa de funcionar.`)) return;
    setProvisoria(undefined);
    await executar(async () => {
      const senha = await ok(supabase.rpc('mlf_redefinir_senha', { p_id: m.id })) as string;
      setProvisoria({ nome: m.nome, senha });
    });
  };
  const termo = busca.trim().toLowerCase();
  const lista = dados
    .filter((m) => `${m.nome} ${m.apartamento} ${m.email}`.toLowerCase().includes(termo))
    .sort((a, b) => Number(b.status === 'pendente') - Number(a.status === 'pendente'));

  return <>
    <Campo rotulo="Buscar por nome, apartamento ou e-mail"><input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} /></Campo>
    <Aviso>{falha}</Aviso>
    {provisoria && <Aviso tipo="ok">Senha provisória de {provisoria.nome}: <strong className="codigo">{provisoria.senha}</strong>. Anote e passe só para essa pessoa, porque ela não será mostrada de novo.</Aviso>}
    {!lista.length && <p>Nenhum morador encontrado.</p>}
    <ul className="lista">{lista.map((m) => (
      <li key={m.id}>
        <span>{m.nome}{m.papel === 'geral' ? ' (administração geral)' : m.papel === 'admin' && ' (administração)'}
          <small>Apto {m.apartamento}, {vinculos[m.vinculo].toLowerCase()}. {m.telefone}. {m.email}</small></span>
        <Selo status={m.status} />
        {m.id !== eu.id && m.papel !== 'geral' && (m.papel === 'morador' || eu.papel === 'geral') && <div className="acoes">
          {m.status !== 'aprovado' && <button disabled={ocupado} onClick={() => salvar(m, { status: 'aprovado' })}>{m.status === 'pendente' ? 'Aprovar' : 'Desbloquear'}</button>}
          {m.status !== 'bloqueado' && <button className="texto perigo" disabled={ocupado} onClick={() => confirm(`Bloquear o acesso de ${m.nome}?`) && salvar(m, { status: 'bloqueado', papel: 'morador' })}>Bloquear</button>}
          <button className="texto" disabled={ocupado} onClick={() => {
            const apartamento = prompt(`Apartamento de ${m.nome}`, m.apartamento)?.trim();
            if (apartamento) salvar(m, { apartamento });
          }}>Trocar apartamento</button>
          <button className="texto" disabled={ocupado} onClick={() => novaSenha(m)}>Gerar nova senha</button>
          {eu.papel === 'geral' && m.status === 'aprovado' && <button className="texto" disabled={ocupado} onClick={() => {
            const papel = m.papel === 'admin' ? 'morador' : 'admin';
            if (confirm(papel === 'admin' ? `Dar acesso de administração a ${m.nome}?` : `Remover o acesso de administração de ${m.nome}?`)) salvar(m, { papel });
          }}>{m.papel === 'admin' ? 'Remover administração' : 'Tornar administrador'}</button>}
        </div>}
      </li>
    ))}</ul>
  </>;
}

const carregarReservas = async () =>
  await ok(supabase.from('mlf_reservas').select('*, morador:mlf_usuarios!morador_id(nome, telefone)')
    .gte('data', hojeIso()).in('status', ['pendente', 'aprovada']).order('data')) as
    (Reserva & { morador: { nome: string; telefone: string } })[];

function Reservas() {
  const { dados, erro, recarregar } = useDados(carregarReservas);
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const decidir = async (r: Reserva, aprovar: boolean) => {
    const motivo = aprovar ? '' : prompt('Motivo da recusa (o morador verá este texto)');
    if (motivo === null) return;
    if (await executar(() => ok(supabase.rpc('mlf_decidir_reserva', { p_id: r.id, p_aprovar: aprovar, p_motivo: motivo })))) recarregar();
  };
  const cancelar = async (r: Reserva) => {
    if (!confirm(`Cancelar a reserva de ${formatarData(r.data)}?`)) return;
    if (await executar(() => ok(supabase.rpc('mlf_cancelar_reserva', { p_id: r.id })))) recarregar();
  };
  return <>
    <Aviso>{falha}</Aviso>
    {!dados.length && <p>Não há reservas futuras.</p>}
    <ul className="lista">{dados.map((r) => (
      <li key={r.id}>
        <span>{formatarData(r.data)}
          <small>{r.morador.nome}, apto {r.apartamento}. {r.morador.telefone}. {r.convidados} convidados{r.observacao && `. ${r.observacao}`}</small></span>
        <Selo status={r.status} />
        <div className="acoes">{r.status === 'pendente' ? <>
          <button disabled={ocupado} onClick={() => decidir(r, true)}>Aprovar</button>
          <button className="texto perigo" disabled={ocupado} onClick={() => decidir(r, false)}>Recusar</button>
        </> : <button className="texto perigo" disabled={ocupado} onClick={() => cancelar(r)}>Cancelar</button>}</div>
      </li>
    ))}</ul>
  </>;
}

const carregarConfig = async () =>
  await ok(supabase.from('mlf_configuracoes').select('*').single()) as Configuracao;

function ConfigSalao() {
  const { dados, erro, recarregar } = useDados(carregarConfig);
  const { ocupado, erro: falha, setErro, executar } = useAcao();
  const [salvo, setSalvo] = useState(false);
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const numero = (nome: keyof Configuracao, rotulo: string, min: number) =>
    <Campo rotulo={rotulo}><input name={nome} type="number" min={min} max={3650} defaultValue={dados[nome] as number} required /></Campo>;
  return (
    <form className="cartao" onChange={() => setSalvo(false)} onSubmit={async (e) => {
      const c = campos(e);
      const [minimo, maximo] = [Number(c.antecedencia_min_dias), Number(c.antecedencia_max_dias)];
      if (maximo < minimo) return setErro('A antecedência máxima precisa ser maior que a mínima.');
      setSalvo(await executar(() => ok(supabase.from('mlf_configuracoes').update({
        salao_capacidade: Number(c.salao_capacidade), max_reservas_ativas: Number(c.max_reservas_ativas),
        antecedencia_min_dias: minimo, antecedencia_max_dias: maximo,
        exige_aprovacao: c.exige_aprovacao === 'on', salao_regras: c.salao_regras,
      }).eq('id', 1))));
    }}>
      <div className="lado-a-lado">
        {numero('salao_capacidade', 'Capacidade (pessoas)', 1)}
        {numero('max_reservas_ativas', 'Reservas ativas por apartamento', 1)}
        {numero('antecedencia_min_dias', 'Antecedência mínima (dias)', 0)}
        {numero('antecedencia_max_dias', 'Antecedência máxima (dias)', 0)}
      </div>
      <label className="marcar"><input name="exige_aprovacao" type="checkbox" defaultChecked={dados.exige_aprovacao} /> A administração aprova cada reserva</label>
      <Campo rotulo="Regras de uso"><textarea name="salao_regras" rows={6} defaultValue={dados.salao_regras} /></Campo>
      <Aviso>{falha}</Aviso>{salvo && <Aviso tipo="ok">Regras salvas.</Aviso>}
      <button disabled={ocupado}>Salvar regras</button>
    </form>
  );
}

const carregarCameras = async () =>
  await ok(supabase.from('mlf_cameras').select('*').order('criado_em')) as Camera[];

function Cameras() {
  const { dados, erro, recarregar } = useDados(carregarCameras);
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const fazer = async (acao: () => Promise<unknown>) => { if (await executar(acao)) recarregar(); };
  return <>
    <ul className="lista">{dados.map((c) => (
      <li key={c.id}>
        <span>{c.nome}{!c.ativa && ' (oculta)'}<small>{c.url}</small></span>
        <div className="acoes">
          <button className="texto" disabled={ocupado} onClick={() => fazer(() => ok(supabase.from('mlf_cameras').update({ ativa: !c.ativa }).eq('id', c.id)))}>{c.ativa ? 'Ocultar' : 'Mostrar'}</button>
          <button className="texto perigo" disabled={ocupado} onClick={() => confirm(`Excluir a câmera "${c.nome}"?`) && fazer(() => ok(supabase.from('mlf_cameras').delete().eq('id', c.id)))}>Excluir</button>
        </div>
      </li>
    ))}</ul>
    <form className="cartao" onSubmit={(e) => {
      const form = e.currentTarget;
      const c = campos(e);
      fazer(async () => {
        await ok(supabase.from('mlf_cameras').insert({
          nome: c.nome.trim(), tipo: c.tipo, url: c.url.trim(), usuario: c.usuario || null, senha: c.senha || null,
        }));
        form.reset();
      });
    }}>
      <h2>Adicionar câmera</h2>
      <Campo rotulo="Nome"><input name="nome" defaultValue="Frente do prédio" minLength={2} maxLength={80} required /></Campo>
      <Campo rotulo="Tipo"><select name="tipo"><option value="hls">Vídeo HLS (.m3u8)</option><option value="pagina">Página do fabricante</option></select></Campo>
      <Campo rotulo="Endereço" dica="Precisa começar com https://. Endereços rtsp:// exigem o conversor descrito em docs/camera.md."><input name="url" type="url" pattern="https://.+" required /></Campo>
      <div className="lado-a-lado">
        <Campo rotulo="Usuário (opcional)"><input name="usuario" autoComplete="off" /></Campo>
        <Campo rotulo="Senha (opcional)"><input name="senha" type="password" autoComplete="new-password" /></Campo>
      </div>
      <p>O aplicativo dos moradores aprovados recebe esse usuário e senha. Use uma conta que só permita assistir.</p>
      <Aviso>{falha}</Aviso>
      <button disabled={ocupado}>Adicionar câmera</button>
    </form>
  </>;
}

const abas = { Moradores, Reservas, 'Regras do salão': ConfigSalao, Câmeras: Cameras };

export default function Administracao() {
  const [aba, setAba] = useState<keyof typeof abas>('Moradores');
  const Conteudo = abas[aba];
  return <>
    <Titulo apoio="Para publicar regimento e atas, use a tela Documentos.">Gestão</Titulo>
    <div className="abas">
      {(Object.keys(abas) as (keyof typeof abas)[]).map((a) =>
        <button key={a} aria-pressed={a === aba} onClick={() => setAba(a)}>{a}</button>)}
    </div>
    <Conteudo />
  </>;
}
