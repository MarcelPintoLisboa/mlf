import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { ok, supabase, type Documento, type Reserva } from '../supabase';
import { useSessao } from '../sessao';
import { Estado, Selo, formatarData, hojeIso, useDados } from '../ui';
import { useCallback } from 'react';

export default function Inicio() {
  const sessao = useSessao();
  const usuario = sessao.usuario!;
  const { acessos, reservas, ocorrencias } = sessao.pedidos;
  const id = usuario.id;
  const { dados, erro, recarregar } = useDados(useCallback(async () => {
    const [minhas, atas] = await Promise.all([
      ok(supabase.from('mlf_reservas').select('*').eq('morador_id', id).gte('data', hojeIso())
        .in('status', ['pendente', 'aprovada']).order('data').limit(1)),
      ok(supabase.from('mlf_documentos').select('*').eq('tipo', 'ata').order('data_documento', { ascending: false }).limit(3)),
    ]);
    return { reserva: minhas[0] as Reserva | undefined, atas: atas as Documento[] };
  }, [id]));

  return <>
    <section className="faixa">
      <p>Apartamento {usuario.apartamento}</p>
      <h1>Olá, {usuario.nome.split(' ')[0]}</h1>
      <Link to="/perfil" className="atalho-perfil">Meu perfil</Link>
    </section>
    {acessos + reservas + ocorrencias > 0 && (
      <section className="cartao pedidos">
        <h2>Esperando a sua aprovação</h2>
        {acessos > 0 && <Link to="/administracao">{acessos === 1 ? '1 pedido de acesso' : `${acessos} pedidos de acesso`} <ArrowRight aria-hidden /></Link>}
        {reservas > 0 && <Link to="/administracao?aba=Reservas">{reservas === 1 ? '1 reserva do salão' : `${reservas} reservas do salão`} <ArrowRight aria-hidden /></Link>}
        {ocorrencias > 0 && <Link to="/administracao?aba=Ocorrências">{ocorrencias === 1 ? '1 ocorrência aberta' : `${ocorrencias} ocorrências abertas`} <ArrowRight aria-hidden /></Link>}
      </section>
    )}
    {!dados ? <Estado erro={erro} recarregar={recarregar} /> : (
      <div className="colunas">
        {sessao.pode('reservar') && <section className="cartao">
          <h2>Sua próxima reserva</h2>
          {dados.reserva
            ? <p className="linha"><strong>{formatarData(dados.reserva.data)}</strong><Selo status={dados.reserva.status} /></p>
            : <p>Você não tem reserva do salão de festas.</p>}
          <Link to="/salao">{dados.reserva ? 'Ver reservas' : 'Reservar o salão'} <ArrowRight aria-hidden /></Link>
        </section>}
        {sessao.pode('ver_documentos') && <section className="cartao">
          <h2>Atas recentes</h2>
          {dados.atas.length
            ? <ul className="lista">{dados.atas.map((a) => <li key={a.id}><span>{a.titulo}</span><small>{formatarData(a.data_documento)}</small></li>)}</ul>
            : <p>Nenhuma ata publicada ainda.</p>}
          <Link to="/documentos">Ver documentos <ArrowRight aria-hidden /></Link>
        </section>}
        {sessao.pode('registrar_ocorrencia') && <section className="cartao">
          <h2>Livro de ocorrências</h2>
          <p>Registre um problema no condomínio, com fotos, áudios ou vídeos.</p>
          <Link to="/ocorrencias">Registrar ou acompanhar <ArrowRight aria-hidden /></Link>
        </section>}
        {sessao.pode('ver_camera') && <section className="cartao">
          <h2>Câmera da frente</h2>
          <p>Veja a entrada do prédio ao vivo.</p>
          <Link to="/camera">Abrir câmera <ArrowRight aria-hidden /></Link>
        </section>}
      </div>
    )}
  </>;
}
