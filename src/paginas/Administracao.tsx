import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { apiChave, apiUrl, ok, supabase, type Camera, type Configuracao, type Permissao, type Usuario, type Reserva } from '../supabase';
import { useSessao } from '../sessao';
import { CamposCadastro } from './Cadastro';
import { ListaOcorrencias } from './Ocorrencias';
import { Aviso, Campo, Estado, Selo, Titulo, campos, formatarData, hojeIso, useAcao, useDados, niveis, vinculos } from '../ui';

const carregarMoradores = async () =>
  await ok(supabase.from('mlf_usuarios').select('*').order('nome')) as Usuario[];

/** Cadastra (sem `valor`) ou edita um usuário. */
function FormUsuario({ valor, podeNomear, aoSalvar, aoCancelar }: {
  valor?: Usuario; podeNomear?: boolean; aoSalvar: (nome: string, senha?: string) => void; aoCancelar?: () => void;
}) {
  const { ocupado, erro, executar } = useAcao();
  return (
    <form className="edicao" onSubmit={async (e) => {
      const form = e.currentTarget;
      const c = campos(e);
      const dados = { p_nome: c.nome, p_telefone: c.telefone, p_apartamento: c.apartamento, p_vinculo: c.vinculo, p_email: c.email };
      let senha: string | undefined;
      if (await executar(async () => {
        if (valor) await ok(supabase.rpc('mlf_editar_usuario', { p_id: valor.id, ...dados }));
        else senha = await ok(supabase.rpc('mlf_criar_usuario', { ...dados, p_papel: c.papel ?? 'morador' })) as string;
      })) { if (!valor) form.reset(); aoSalvar(c.nome, senha); }
    }}>
      <CamposCadastro valor={valor} />
      <Campo rotulo="E-mail de acesso"><input name="email" type="email" autoComplete="off" maxLength={200} defaultValue={valor?.email} required /></Campo>
      {podeNomear && <Campo rotulo="Tipo de acesso"><select name="papel"><option value="morador">Morador</option><option value="admin">Administrador</option></select></Campo>}
      <Aviso>{erro}</Aviso>
      <div className="acoes">
        <button disabled={ocupado}>{valor ? 'Salvar dados' : 'Cadastrar e gerar senha'}</button>
        {aoCancelar && <button type="button" className="texto" onClick={aoCancelar}>Cancelar</button>}
      </div>
    </form>
  );
}

function Moradores({ pedidos = false }: { pedidos?: boolean }) {
  const sessao = useSessao();
  const eu = sessao.usuario!;
  const [editando, setEditando] = useState('');
  const [provisoria, setProvisoria] = useState<{ nome: string; senha: string }>();
  const { dados, erro, recarregar } = useDados(carregarMoradores);
  const [busca, setBusca] = useState('');
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;

  const salvar = async (m: Usuario, mudanca: Partial<Usuario>) => {
    const n = { ...m, ...mudanca };
    if (await executar(() => ok(supabase.rpc('mlf_atualizar_usuario', {
      p_id: m.id, p_status: n.status, p_papel: n.papel, p_apartamento: n.apartamento,
    })))) { recarregar(); sessao.contarPedidos(); }
  };
  const excluir = async (m: Usuario) => {
    if (!confirm(`Excluir ${m.nome}? O acesso e todas as reservas dessa pessoa serão apagados. As ocorrências continuam no livro. Isso não pode ser desfeito.`)) return;
    if (await executar(() => ok(supabase.rpc('mlf_excluir_usuario', { p_id: m.id })))) { recarregar(); sessao.contarPedidos(); }
  };
  const mudarNivel = async (m: Usuario, nivel: string) => {
    if (nivel === 'admin' && !confirm(`Dar acesso de administração a ${m.nome}?`)) return;
    if (await executar(() => ok(supabase.rpc('mlf_definir_nivel', { p_id: m.id, p_nivel: nivel })))) recarregar();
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
    .filter((m) => (m.status === 'pendente') === pedidos)
    .filter((m) => `${m.nome} ${m.apartamento} ${m.email}`.toLowerCase().includes(termo));

  return <>
    {!pedidos && <details className="cartao">
      <summary>Cadastrar usuário</summary>
      <p>A pessoa já entra aprovada. O sistema gera uma senha provisória para você passar a ela.</p>
      <FormUsuario podeNomear={eu.papel === 'geral'} aoSalvar={(nome, senha) => { setProvisoria({ nome, senha: senha! }); recarregar(); }} />
    </details>}
    {!pedidos && <Campo rotulo="Buscar por nome, apartamento ou e-mail"><input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} /></Campo>}
    <Aviso>{falha}</Aviso>
    {provisoria && <Aviso tipo="ok">Senha provisória de {provisoria.nome}: <strong className="codigo">{provisoria.senha}</strong>. Anote e passe só para essa pessoa, porque ela não será mostrada de novo.</Aviso>}
    {!lista.length && <p>{pedidos ? 'Nenhum pedido esperando aprovação.' : 'Nenhum morador encontrado.'}</p>}
    <ul className="lista">{lista.map((m) => (
      <li key={m.id}>
        <span>{m.nome}{m.papel === 'geral' ? ' (administração geral)' : m.papel === 'admin' && ' (administração)'}
          <small>Apto {m.apartamento}, {(m.papel === 'morador' ? vinculos[m.vinculo] : 'Administrador').toLowerCase()}. {m.telefone}. {m.email}{pedidos && `. Pedido em ${new Date(m.criado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`}</small></span>
        <Selo status={m.status} />
        {m.id !== eu.id && m.papel !== 'geral' && (m.papel === 'morador' || eu.papel === 'geral') && <div className="acoes">
          {m.status !== 'aprovado' && <button disabled={ocupado} onClick={() => salvar(m, { status: 'aprovado' })}>{m.status === 'pendente' ? 'Aprovar' : 'Desbloquear'}</button>}
          {m.status !== 'bloqueado' && <button className="texto perigo" disabled={ocupado} onClick={() => confirm(pedidos ? `Recusar o pedido de ${m.nome}? A pessoa ficará bloqueada.` : `Bloquear o acesso de ${m.nome}?`) && salvar(m, { status: 'bloqueado', papel: 'morador' })}>{pedidos ? 'Recusar' : 'Bloquear'}</button>}
          <button className="texto" onClick={() => setEditando(m.id)}>Editar dados</button>
          {!pedidos && <button className="texto" disabled={ocupado} onClick={() => novaSenha(m)}>Gerar nova senha</button>}
          <label className="nivel">Nível
            <select value={m.papel === 'morador' ? m.vinculo : 'admin'} disabled={ocupado} onChange={(e) => mudarNivel(m, e.target.value)}>
              {Object.entries(niveis).map(([v, nome]) => <option key={v} value={v} disabled={v === 'admin' && eu.papel !== 'geral'}>{nome}</option>)}
            </select>
          </label>
          <button className="texto perigo" disabled={ocupado} onClick={() => excluir(m)}>Excluir</button>
        </div>}
        {m.id === eu.id && editando !== m.id && <button className="texto" onClick={() => setEditando(m.id)}>Editar dados</button>}
        {editando === m.id && <FormUsuario valor={m} aoCancelar={() => setEditando('')}
          aoSalvar={() => { setEditando(''); recarregar(); if (m.id === eu.id) sessao.recarregar(); }} />}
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
  const { contarPedidos } = useSessao();
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const decidir = async (r: Reserva, aprovar: boolean) => {
    const motivo = aprovar ? '' : prompt('Motivo da recusa (o morador verá este texto)');
    if (motivo === null) return;
    if (await executar(() => ok(supabase.rpc('mlf_decidir_reserva', { p_id: r.id, p_aprovar: aprovar, p_motivo: motivo })))) { recarregar(); contarPedidos(); }
  };
  const cancelar = async (r: Reserva) => {
    if (!confirm(`Cancelar a reserva de ${formatarData(r.data)}?`)) return;
    if (await executar(() => ok(supabase.rpc('mlf_cancelar_reserva', { p_id: r.id })))) { recarregar(); contarPedidos(); }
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

/** Arquivo que o administrador abre no computador do condomínio. Já leva o código. */
function baixarConector(codigo: string) {
  const script = new URL('conector/conectar-camera.ps1', document.baseURI.split('#')[0]).href;
  const linhas = [
    '@echo off', 'title Conector de camera - Comunidade MLF',
    `set "MLF_API=${apiUrl}"`, `set "MLF_CHAVE=${apiChave}"`, `set "MLF_CODIGO=${codigo}"`,
    'set "PASTA=%LOCALAPPDATA%\\MLF-Camera"', 'if not exist "%PASTA%" mkdir "%PASTA%"',
    `curl.exe -fsSL "${script}" -o "%PASTA%\\conectar-camera.ps1"`,
    'if errorlevel 1 (echo Sem internet. Tente de novo. & pause & exit /b 1)',
    'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PASTA%\\conectar-camera.ps1"', 'pause', '',
  ];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([linhas.join('\r\n')], { type: 'application/octet-stream' }));
  link.download = 'conectar-camera.cmd';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

function ConectarCamera({ total, recarregar }: { total: number; recarregar: () => void }) {
  const { ocupado, erro, executar } = useAcao();
  const [pedido, setPedido] = useState<{ codigo: string; antes: number }>();
  const conectou = pedido !== undefined && total > pedido.antes;
  useEffect(() => {
    if (!pedido || conectou) return;
    const relogio = setInterval(recarregar, 8000);
    return () => clearInterval(relogio);
  }, [pedido, conectou, recarregar]);
  return (
    <section className="cartao">
      <h2>Conectar câmera com código</h2>
      {conectou && <Aviso tipo="ok">Câmera conectada. Os moradores já podem assistir.</Aviso>}
      {!pedido || conectou ? (
        <form onSubmit={async (e) => {
          const { nome } = campos(e);
          await executar(async () => {
            const codigo = await ok(supabase.rpc('mlf_gerar_codigo_camera', { p_nome: nome })) as string;
            setPedido({ codigo, antes: total });
          });
        }}>
          <p>Abra esta tela em um computador com Windows que fique sempre ligado, na mesma rede da câmera. Tenha em mãos o usuário e a senha dela.</p>
          <Campo rotulo="Nome da câmera"><input name="nome" defaultValue="Frente do prédio" minLength={2} maxLength={80} required /></Campo>
          <Aviso>{erro}</Aviso>
          <button disabled={ocupado}>Gerar código</button>
        </form>
      ) : <>
        <p>Código: <strong className="codigo grande">{pedido.codigo.slice(0, 4)}-{pedido.codigo.slice(4)}</strong></p>
        <ol className="passos">
          <li>Baixe o conector neste computador. O código já vai dentro dele e vale por 30 minutos.</li>
          <li>Abra o arquivo baixado. Se o Windows avisar, clique em "Mais informações" e em "Executar assim mesmo".</li>
          <li>Escolha a marca e a câmera encontrada na rede. Depois, digite o usuário e a senha dela.</li>
        </ol>
        <button onClick={() => baixarConector(pedido.codigo)}>Baixar conector</button>
        <p role="status">Esperando a câmera se conectar…</p>
        <button className="texto" onClick={() => setPedido(undefined)}>Gerar outro código</button>
      </>}
    </section>
  );
}

/** O conector dá sinal a cada minuto. */
const semSinal = (c: Camera) => c.visto_em !== null && Date.now() - new Date(c.visto_em).getTime() > 3 * 60_000;

function Cameras() {
  const { dados, erro, recarregar } = useDados(carregarCameras);
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const fazer = async (acao: () => Promise<unknown>) => { if (await executar(acao)) recarregar(); };
  return <>
    <ConectarCamera total={dados.length} recarregar={recarregar} />
    <ul className="lista">{dados.map((c) => (
      <li key={c.id}>
        <span>{c.nome}{!c.ativa && ' (oculta)'}<small>{c.visto_em === null ? c.url : semSinal(c) ? `Sem sinal desde ${new Date(c.visto_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Confira o computador do conector.` : 'Conectada'}</small></span>
        <div className="acoes">
          <button className="texto" disabled={ocupado} onClick={() => fazer(() => ok(supabase.from('mlf_cameras').update({ ativa: !c.ativa }).eq('id', c.id)))}>{c.ativa ? 'Ocultar' : 'Mostrar'}</button>
          <button className="texto perigo" disabled={ocupado} onClick={() => confirm(`Excluir a câmera "${c.nome}"?`) && fazer(() => ok(supabase.from('mlf_cameras').delete().eq('id', c.id)))}>Excluir</button>
        </div>
      </li>
    ))}</ul>
    <details className="cartao">
    <summary>Cadastrar por endereço (avançado)</summary>
    <form onSubmit={(e) => {
      const form = e.currentTarget;
      const c = campos(e);
      fazer(async () => {
        await ok(supabase.from('mlf_cameras').insert({
          nome: c.nome.trim(), tipo: c.tipo, url: c.url.trim(), usuario: c.usuario || null, senha: c.senha || null,
        }));
        form.reset();
      });
    }}>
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
    </details>
  </>;
}

const deMorador: [Permissao, string][] = [
  ['ver_documentos', 'Ver e baixar documentos'], ['reservar', 'Reservar o salão'], ['ver_camera', 'Ver a câmera'],
  ['ver_festas', 'Ver festas e pagar'],
  ['registrar_ocorrencia', 'Registrar ocorrências'],
];
const deGestao: [Permissao, string][] = [
  ['publicar_documentos', 'Publicar e excluir documentos'], ['gerir_reservas', 'Aprovar reservas e definir regras do salão'],
  ['gerir_usuarios', 'Aprovar e gerir usuários'], ['gerir_cameras', 'Configurar câmeras'],
  ['gerir_festas', 'Cadastrar festas e links de pagamento'],
  ['gerir_ocorrencias', 'Ver e responder ocorrências'],
];
const carregarPermissoes = async () => new Set((
  await ok(supabase.from('mlf_permissoes').select('nivel, permissao')) as { nivel: string; permissao: string }[]
).map((p) => `${p.nivel}:${p.permissao}`));

function Niveis() {
  const geral = useSessao().usuario!.papel === 'geral';
  const { dados, erro, recarregar } = useDados(carregarPermissoes);
  const { ocupado, erro: falha, executar } = useAcao();
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const mudar = async (nivel: string, permissao: Permissao, permitir: boolean) => {
    await executar(() => ok(supabase.rpc('mlf_definir_permissao', { p_nivel: nivel, p_permissao: permissao, p_permitir: permitir })));
    recarregar();
  };
  return <>
    <p>{geral ? 'Marque o que cada nível pode fazer. A mudança vale na hora para todos daquele nível.' : 'Só o administrador geral pode alterar os níveis.'} Para trocar o nível de uma pessoa, use a aba Moradores.</p>
    <Aviso>{falha}</Aviso>
    <div className="colunas">
      {Object.entries(niveis).map(([nivel, nome]) => (
        <fieldset key={nivel} className="cartao" disabled={!geral || ocupado}>
          <legend>{nome}</legend>
          {[...deMorador, ...(nivel === 'admin' ? deGestao : [])].map(([p, texto]) => (
            <label key={p} className="marcar">
              <input type="checkbox" checked={dados.has(`${nivel}:${p}`)} onChange={(e) => mudar(nivel, p, e.target.checked)} /> {texto}
            </label>
          ))}
          {nivel !== 'admin' && <small>Consulta, reserva e registra ocorrências. Não publica nem altera nada.</small>}
        </fieldset>
      ))}
      <div className="cartao"><h2>Administrador geral</h2><p>Tem todas as permissões. É o único que nomeia administradores e altera os níveis.</p></div>
    </div>
  </>;
}

const Pedidos = () => <Moradores pedidos />;
const TodasOcorrencias = () => <ListaOcorrencias todas />;
const abas = { 'Pedidos de acesso': Pedidos, Moradores, Níveis: Niveis, Reservas, Ocorrências: TodasOcorrencias, 'Regras do salão': ConfigSalao, Câmeras: Cameras };

const permissaoDaAba: Record<keyof typeof abas, Permissao> = {
  'Pedidos de acesso': 'gerir_usuarios', Moradores: 'gerir_usuarios', Níveis: 'gerir_usuarios',
  Ocorrências: 'gerir_ocorrencias', Reservas: 'gerir_reservas', 'Regras do salão': 'gerir_reservas', Câmeras: 'gerir_cameras',
};

export default function Administracao() {
  const { pedidos, pode } = useSessao();
  const [busca, setBusca] = useSearchParams();
  const visiveis = (Object.keys(abas) as (keyof typeof abas)[]).filter((a) => pode(permissaoDaAba[a]));
  const pedida = busca.get('aba') as keyof typeof abas;
  const aba = visiveis.includes(pedida) ? pedida : visiveis[0];

  const contagem: Partial<Record<keyof typeof abas, number>> = { 'Pedidos de acesso': pedidos.acessos, Reservas: pedidos.reservas, Ocorrências: pedidos.ocorrencias };
  const Conteudo = abas[aba];
  return <>
    <Titulo apoio="Para publicar regimento e atas, use a tela Documentos. Para cadastrar festas, use a tela Festas.">Gestão</Titulo>
    <div className="abas">
      {visiveis.map((a) =>
        <button key={a} aria-pressed={a === aba} onClick={() => setBusca({ aba: a }, { replace: true })}>{a}{contagem[a] ? ` (${contagem[a]})` : ''}</button>)}
    </div>
    <Conteudo />
  </>;
}
