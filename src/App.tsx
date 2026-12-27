import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { BookOpenText, CalendarDays, Cctv, FileText, House, PartyPopper, ShieldCheck, UserRound } from 'lucide-react';
import { configurado } from './supabase';
import { useSessao } from './sessao';
import { Aviso } from './ui';
import { Acesso, Moldura, TrocaObrigatoria } from './paginas/Acesso';
import { Situacao } from './paginas/Cadastro';
import Inicio from './paginas/Inicio';
import Documentos from './paginas/Documentos';
import Salao from './paginas/Salao';
import Ocorrencias from './paginas/Ocorrencias';
import Festas from './paginas/Festas';
import CameraFrente from './paginas/CameraFrente';
import Perfil from './paginas/Perfil';
import Administracao from './paginas/Administracao';

export default function App() {
  const { usuario, pode, carregando, erro, recarregar, sair, pedidos } = useSessao();

  if (!configurado)
    return <Moldura><h1>Falta configurar</h1><p>Defina VITE_SUPABASE_ANON_KEY antes de gerar o aplicativo. O passo a passo está no README.</p></Moldura>;
  if (carregando) return <Moldura><p role="status">Carregando…</p></Moldura>;
  if (erro && !usuario)
    return (
      <Moldura>
        <h1>Não conseguimos abrir seu cadastro</h1><Aviso>{erro}</Aviso>
        <button onClick={recarregar}>Tentar de novo</button>
        <button className="texto" onClick={sair}>Sair</button>
      </Moldura>
    );
  if (!usuario) return <Acesso />;
  if (usuario.trocar_senha) return <TrocaObrigatoria />;
  if (usuario.status !== 'aprovado') return <Situacao usuario={usuario} />;

  const admin = pode('gerir_usuarios') || pode('gerir_reservas') || pode('gerir_cameras') || pode('gerir_ocorrencias');
  const documentos = pode('ver_documentos') || pode('publicar_documentos');
  const festas = pode('ver_festas') || pode('gerir_festas');
  const pendencias = pedidos.acessos + pedidos.reservas + pedidos.ocorrencias;
  const itens = [
    { para: '/', nome: 'Início', Icone: House },
    ...(documentos ? [{ para: '/documentos', nome: 'Documentos', Icone: FileText }] : []),
    ...(pode('reservar') ? [{ para: '/salao', nome: 'Salão', Icone: CalendarDays }] : []),
    ...(festas ? [{ para: '/festas', nome: 'Festas', Icone: PartyPopper }] : []),
    ...(pode('ver_camera') ? [{ para: '/camera', nome: 'Câmera', Icone: Cctv }] : []),
    ...(pode('registrar_ocorrencia') ? [{ para: '/ocorrencias', nome: 'Ocorrências', Icone: BookOpenText }] : []),
    ...(admin ? [{ para: '/administracao', nome: 'Gestão', Icone: ShieldCheck }] : []),
    { para: '/perfil', nome: 'Perfil', Icone: UserRound },
  ];

  return (
    <div className="app">
      <aside className="lateral">
        <img src="./predio.png" alt="Morada Larga do Feitosa" />
        <nav aria-label="Principal">
          {itens.map(({ para, nome, Icone }) => (
            <NavLink key={para} to={para} end={para === '/'} data-rota={para}><Icone aria-hidden /><span>{nome}</span>
              {para === '/administracao' && pendencias > 0 && <b className="contador" aria-label={`${pendencias} pedidos para aprovar`}>{pendencias}</b>}</NavLink>
          ))}
        </nav>
      </aside>
      <main>
        <Routes>
          <Route path="/" element={<Inicio />} />
          {documentos && <Route path="/documentos" element={<Documentos />} />}
          {pode('reservar') && <Route path="/salao" element={<Salao />} />}
          {pode('registrar_ocorrencia') && <Route path="/ocorrencias" element={<Ocorrencias />} />}
          {festas && <Route path="/festas" element={<Festas />} />}
          {pode('ver_camera') && <Route path="/camera" element={<CameraFrente />} />}
          <Route path="/perfil" element={<Perfil />} />
          {admin && <Route path="/administracao" element={<Administracao />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
