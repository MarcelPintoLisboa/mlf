import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { CalendarDays, Cctv, FileText, House, ShieldCheck, UserRound } from 'lucide-react';
import { configurado, ehAdmin } from './supabase';
import { useSessao } from './sessao';
import { Aviso } from './ui';
import { Acesso, Moldura, TrocaObrigatoria } from './paginas/Acesso';
import { Situacao } from './paginas/Cadastro';
import Inicio from './paginas/Inicio';
import Documentos from './paginas/Documentos';
import Salao from './paginas/Salao';
import CameraFrente from './paginas/CameraFrente';
import Perfil from './paginas/Perfil';
import Administracao from './paginas/Administracao';

export default function App() {
  const { usuario, carregando, erro, recarregar, sair } = useSessao();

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

  const admin = ehAdmin(usuario);
  const itens = [
    { para: '/', nome: 'Início', Icone: House },
    { para: '/documentos', nome: 'Documentos', Icone: FileText },
    { para: '/salao', nome: 'Salão', Icone: CalendarDays },
    { para: '/camera', nome: 'Câmera', Icone: Cctv },
    ...(admin ? [{ para: '/administracao', nome: 'Gestão', Icone: ShieldCheck }] : []),
    { para: '/perfil', nome: 'Perfil', Icone: UserRound },
  ];

  return (
    <div className="app">
      <aside className="lateral">
        <img src="./predio.png" alt="Morada Larga do Feitosa" />
        <nav aria-label="Principal">
          {itens.map(({ para, nome, Icone }) => (
            <NavLink key={para} to={para} end={para === '/'}><Icone aria-hidden /><span>{nome}</span></NavLink>
          ))}
        </nav>
      </aside>
      <main>
        <Routes>
          <Route path="/" element={<Inicio />} />
          <Route path="/documentos" element={<Documentos />} />
          <Route path="/salao" element={<Salao />} />
          <Route path="/camera" element={<CameraFrente />} />
          <Route path="/perfil" element={<Perfil />} />
          {admin && <Route path="/administracao" element={<Administracao />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
