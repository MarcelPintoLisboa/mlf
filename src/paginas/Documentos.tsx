import { useState } from 'react';
import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { FileText } from 'lucide-react';
import { ok, supabase, type Documento } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, Estado, Titulo, campos, formatarData, hojeIso, useAcao, useDados } from '../ui';

const grupos = { regimento: 'Regimento interno', ata: 'Atas de reuniões', outro: 'Outros documentos' };
const carregar = async () =>
  await ok(supabase.from('mlf_documentos').select('*').order('data_documento', { ascending: false })) as Documento[];

async function abrir(d: Documento) {
  // A aba precisa abrir no clique; depois da espera o navegador a bloquearia.
  const nativo = Capacitor.isNativePlatform();
  const aba = nativo ? null : window.open('', '_blank');
  try {
    const { signedUrl } = await ok(supabase.storage.from('mlf-documentos').createSignedUrl(d.caminho, 300));
    if (nativo) await Browser.open({ url: signedUrl });
    else if (aba) aba.location.href = signedUrl;
    else location.href = signedUrl;
  } catch (e) { aba?.close(); throw e; }
}

function Publicar({ aoPublicar }: { aoPublicar: () => void }) {
  const { ocupado, erro, setErro, executar } = useAcao();
  return (
    <details className="cartao">
      <summary>Publicar documento</summary>
      <form onSubmit={async (e) => {
        const form = e.currentTarget;
        const c = campos(e);
        const arquivo = new FormData(form).get('arquivo') as File;
        if (arquivo.size > 20 * 1024 * 1024) return setErro('O arquivo passa de 20 MB.');
        const caminho = `${c.tipo}/${crypto.randomUUID()}.pdf`;
        const pasta = supabase.storage.from('mlf-documentos');
        const certo = await executar(async () => {
          await ok(pasta.upload(caminho, arquivo, { contentType: 'application/pdf' }));
          try {
            await ok(supabase.from('mlf_documentos').insert({
              tipo: c.tipo, titulo: c.titulo.trim(), data_documento: c.data, caminho,
            }));
          } catch (falha) { await pasta.remove([caminho]); throw falha; }
        });
        if (certo) { form.reset(); aoPublicar(); }
      }}>
        <Campo rotulo="Título"><input name="titulo" minLength={3} maxLength={200} required /></Campo>
        <div className="lado-a-lado">
          <Campo rotulo="Tipo"><select name="tipo" defaultValue="ata">
            <option value="ata">Ata de reunião</option><option value="regimento">Regimento</option><option value="outro">Outro</option>
          </select></Campo>
          <Campo rotulo="Data do documento"><input name="data" type="date" defaultValue={hojeIso()} required /></Campo>
        </div>
        <Campo rotulo="Arquivo PDF" dica="Até 20 MB."><input name="arquivo" type="file" accept="application/pdf" required /></Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>{ocupado ? 'Publicando…' : 'Publicar'}</button>
      </form>
    </details>
  );
}

export default function Documentos() {
  const admin = useSessao().pode('publicar_documentos');
  const { dados, erro, recarregar } = useDados(carregar);
  const [busca, setBusca] = useState('');
  const acao = useAcao();

  const excluir = async (d: Documento) => {
    if (!confirm(`Excluir "${d.titulo}"? Os moradores deixarão de ver este documento.`)) return;
    if (await acao.executar(async () => {
      await ok(supabase.storage.from('mlf-documentos').remove([d.caminho]));
      await ok(supabase.from('mlf_documentos').delete().eq('id', d.id));
    })) recarregar();
  };
  const achados = dados?.filter((d) => d.titulo.toLowerCase().includes(busca.trim().toLowerCase()));

  return <>
    <Titulo apoio="Regimento, atas e comunicados oficiais em PDF.">Documentos</Titulo>
    {admin && <Publicar aoPublicar={recarregar} />}
    <Aviso>{acao.erro}</Aviso>
    {!achados ? <Estado erro={erro} recarregar={recarregar} /> : <>
      <Campo rotulo="Buscar pelo título"><input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} /></Campo>
      {(Object.keys(grupos) as (keyof typeof grupos)[]).map((tipo) => {
        const itens = achados.filter((d) => d.tipo === tipo);
        if (tipo === 'outro' && !itens.length) return null;
        return (
          <section key={tipo} className="grupo">
            <h2>{grupos[tipo]}</h2>
            {!itens.length && <p>{busca ? 'Nada encontrado com esse título.' : 'Nenhum documento publicado ainda.'}</p>}
            <ul className="lista">{itens.map((d) => (
              <li key={d.id}>
                <button className="documento" onClick={() => acao.executar(() => abrir(d))}>
                  <FileText aria-hidden /><span>{d.titulo}<small>{formatarData(d.data_documento)}</small></span>
                </button>
                {admin && <button className="texto perigo" aria-label={`Excluir ${d.titulo}`} disabled={acao.ocupado} onClick={() => excluir(d)}>Excluir</button>}
              </li>
            ))}</ul>
          </section>
        );
      })}
    </>}
  </>;
}
