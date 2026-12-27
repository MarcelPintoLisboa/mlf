import { useCallback, useState } from 'react';
import { Paperclip } from 'lucide-react';
import { abrirArquivo } from '../arquivos';
import { ok, supabase, type Ocorrencia } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, Estado, Selo, Titulo, campos, useAcao, useDados } from '../ui';

const BUCKET = 'mlf-ocorrencias';
const LIMITE_MB = 50;
const aceitos = /^(image\/(jpeg|png|webp|gif|heic|heif)|audio\/.+|video\/.+)$/;
const dataHora = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function Registrar({ aoEnviar }: { aoEnviar: (numero: number) => void }) {
  const u = useSessao().usuario!;
  const [andamento, setAndamento] = useState('');
  const { ocupado, erro, setErro, executar } = useAcao();
  return (
    <section className="cartao">
      <p>Se a ocorrência precisar de provas, é muito importante enviar fotos, áudios ou vídeos que comprovem o fato.</p>
      <dl>
        <dt>Nome</dt><dd>{u.nome}</dd>
        <dt>Apartamento</dt><dd>{u.apartamento}</dd>
        <dt>Celular</dt><dd>{u.telefone}</dd>
        <dt>E-mail</dt><dd>{u.email}</dd>
      </dl>
      <form onSubmit={async (e) => {
        const form = e.currentTarget;
        const { descricao } = campos(e);
        const arquivos = (new FormData(form).getAll('provas') as File[]).filter((a) => a.size > 0);
        if (arquivos.length > 5) return setErro('Envie até 5 arquivos por ocorrência.');
        const grande = arquivos.find((a) => a.size > LIMITE_MB * 1024 * 1024);
        if (grande) return setErro(`O arquivo "${grande.name}" passa de ${LIMITE_MB} MB.`);
        const recusado = arquivos.find((a) => !aceitos.test(a.type));
        if (recusado) return setErro(`O arquivo "${recusado.name}" não é uma foto, um áudio ou um vídeo aceito.`);

        const pasta = supabase.storage.from(BUCKET);
        const enviados: { caminho: string; nome: string }[] = [];
        let numero = 0;
        const certo = await executar(async () => {
          try {
            for (const [i, a] of arquivos.entries()) {
              setAndamento(`Enviando arquivo ${i + 1} de ${arquivos.length}…`);
              const extensao = a.name.match(/\.([a-z0-9]{1,8})$/i)?.[1].toLowerCase() ?? 'bin';
              const caminho = `${u.id}/${crypto.randomUUID()}.${extensao}`;
              await ok(pasta.upload(caminho, a, { contentType: a.type }));
              enviados.push({ caminho, nome: a.name });
            }
            setAndamento('Registrando…');
            numero = await ok(supabase.rpc('mlf_registrar_ocorrencia', { p_descricao: descricao, p_anexos: enviados })) as number;
          } catch (falha) {
            if (enviados.length) await pasta.remove(enviados.map((x) => x.caminho)).catch(() => {});
            throw falha;
          }
        });
        setAndamento('');
        if (certo) { form.reset(); aoEnviar(numero); }
      }}>
        <Campo rotulo="Descreva a sua ocorrência" dica="Conte o que aconteceu, onde, o dia e o horário.">
          <textarea name="descricao" rows={6} minLength={10} maxLength={4000} required />
        </Campo>
        <Campo rotulo="Fotos, áudios ou vídeos (opcional)" dica={`Até 5 arquivos, de até ${LIMITE_MB} MB cada.`}>
          <input name="provas" type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif,audio/*,video/*" multiple />
        </Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>{ocupado ? andamento || 'Enviando…' : 'Enviar ocorrência'}</button>
      </form>
    </section>
  );
}

function Responder({ o, aoSalvar }: { o: Ocorrencia; aoSalvar: () => void }) {
  const { ocupado, erro, executar } = useAcao();
  return (
    <details>
      <summary>{o.resposta ? 'Alterar resposta' : 'Responder'}</summary>
      <form onSubmit={async (e) => {
        const c = campos(e);
        if (await executar(() => ok(supabase.rpc('mlf_responder_ocorrencia', { p_id: o.id, p_status: c.status, p_resposta: c.resposta })))) aoSalvar();
      }}>
        <Campo rotulo="Situação"><select name="status" defaultValue={o.status === 'aberta' ? 'em_andamento' : o.status}>
          <option value="aberta">Aberta</option><option value="em_andamento">Em andamento</option><option value="resolvida">Resolvida</option>
        </select></Campo>
        <Campo rotulo="Resposta ao morador (opcional)"><textarea name="resposta" rows={3} maxLength={2000} defaultValue={o.resposta ?? ''} /></Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>Salvar</button>
      </form>
    </details>
  );
}

/** Lista as ocorrências do próprio morador ou, na Gestão, todas. */
export function ListaOcorrencias({ todas = false, versao = 0 }: { todas?: boolean; versao?: number }) {
  const { usuario, contarPedidos } = useSessao();
  const id = usuario!.id;
  const [filtro, setFiltro] = useState('');
  const acao = useAcao();
  const { dados, erro, recarregar } = useDados(useCallback(async () => {
    void versao; // recarrega depois de um novo registro
    const consulta = supabase.from('mlf_ocorrencias').select('*, anexos:mlf_ocorrencia_anexos(caminho, nome)').order('criado_em', { ascending: false });
    return await ok(todas ? consulta : consulta.eq('usuario_id', id)) as Ocorrencia[];
  }, [todas, id, versao]));
  if (!dados) return <Estado erro={erro} recarregar={recarregar} />;
  const lista = dados.filter((o) => !filtro || o.status === filtro);
  return <>
    {todas && <Campo rotulo="Mostrar"><select value={filtro} onChange={(e) => setFiltro(e.target.value)}>
      <option value="">Todas</option><option value="aberta">Abertas</option><option value="em_andamento">Em andamento</option><option value="resolvida">Resolvidas</option>
    </select></Campo>}
    <Aviso>{acao.erro}</Aviso>
    {!lista.length && <p>{todas ? 'Nenhuma ocorrência nesta situação.' : 'Você ainda não registrou ocorrências.'}</p>}
    {lista.map((o) => (
      <article key={o.id} className="cartao">
        <div className="linha"><h2>Ocorrência nº {o.numero}</h2><Selo status={o.status} /></div>
        <small>{dataHora(o.criado_em)}{todas && `. ${o.nome}, apto ${o.apartamento}. ${o.telefone}. ${o.email}`}</small>
        <p className="preserva">{o.descricao}</p>
        {o.anexos.length > 0 && <div className="acoes">{o.anexos.map((a) => (
          <button key={a.caminho} className="secundario anexo" onClick={() => acao.executar(() => abrirArquivo(BUCKET, a.caminho))}>
            <Paperclip aria-hidden /><span>{a.nome}</span>
          </button>
        ))}</div>}
        {o.resposta && <div className="aviso info"><strong>Resposta da administração</strong><p className="preserva">{o.resposta}</p></div>}
        {todas && <Responder key={`${o.status}${o.resposta}`} o={o} aoSalvar={() => { recarregar(); contarPedidos(); }} />}
      </article>
    ))}
  </>;
}

export default function Ocorrencias() {
  const { contarPedidos } = useSessao();
  const [numero, setNumero] = useState(0);
  return <>
    <Titulo apoio="Só você e a administração veem o que for registrado aqui.">Livro de ocorrências</Titulo>
    {numero > 0 && <Aviso tipo="ok">Ocorrência nº {numero} registrada. Acompanhe a resposta abaixo.</Aviso>}
    <Registrar aoEnviar={(n) => { setNumero(n); contarPedidos(); scrollTo(0, 0); }} />
    <section className="grupo"><h2>Minhas ocorrências</h2><ListaOcorrencias versao={numero} /></section>
  </>;
}
