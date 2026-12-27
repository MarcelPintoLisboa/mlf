import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { guardarSessao, mensagem, ok, supabase, temSessao, type Permissao, type Usuario } from './supabase';
import { hojeIso } from './ui';

interface Pedidos { acessos: number; reservas: number; ocorrencias: number }
const nenhum: Pedidos = { acessos: 0, reservas: 0, ocorrencias: 0 };

interface Sessao {
  usuario: Usuario | null;
  /** Diz se o nível do usuário permite a ação. O banco confere de novo a cada pedido. */
  pode: (p: Permissao) => boolean;
  carregando: boolean;
  erro: string;
  iniciar: (token: string) => Promise<void>;
  recarregar: () => Promise<void>;
  /** O que espera aprovação da administração. */
  pedidos: Pedidos;
  contarPedidos: () => Promise<void>;
  sair: () => Promise<void>;
}
const Contexto = createContext<Sessao>(null!);
export const useSessao = () => useContext(Contexto);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [permissoes, setPermissoes] = useState<Permissao[]>([]);
  const [carregando, setCarregando] = useState(temSessao);
  const [erro, setErro] = useState('');

  const recarregar = useCallback(async () => {
    setErro('');
    try {
      const [[eu], minhas] = await Promise.all([
        ok(supabase.rpc('mlf_meu_cadastro')) as Promise<Usuario[]>,
        ok(supabase.rpc('mlf_minhas_permissoes')) as Promise<Permissao[]>,
      ]);
      if (!eu) guardarSessao(null); // sessão vencida ou encerrada pela administração
      setPermissoes(minhas);
      setUsuario(eu ?? null);
    } catch (e) { setErro(mensagem(e)); }
    setCarregando(false);
  }, []);
  useEffect(() => { if (temSessao()) recarregar(); }, [recarregar]);

  const [pedidos, setPedidos] = useState(nenhum);
  const pode = useCallback((p: Permissao) => permissoes.includes(p), [permissoes]);
  const veAcessos = pode('gerir_usuarios'), veReservas = pode('gerir_reservas'), veOcorrencias = pode('gerir_ocorrencias');
  const admin = Boolean(usuario) && (veAcessos || veReservas || veOcorrencias);
  const contarPedidos = useCallback(async () => {
    try {
      const [acessos, reservas, ocorrencias] = await Promise.all([
        veAcessos ? ok(supabase.from('mlf_usuarios').select('id').eq('status', 'pendente')) : [],
        veReservas ? ok(supabase.from('mlf_reservas').select('id').eq('status', 'pendente').gte('data', hojeIso())) : [],
        veOcorrencias ? ok(supabase.from('mlf_ocorrencias').select('id').eq('status', 'aberta')) : [],
      ]);
      setPedidos({ acessos: acessos.length, reservas: reservas.length, ocorrencias: ocorrencias.length });
    }
    catch { /* tenta de novo na próxima vez */ }
  }, [veAcessos, veReservas, veOcorrencias]);
  useEffect(() => {
    if (!admin) return setPedidos(nenhum);
    contarPedidos();
    const verificar = () => { if (!document.hidden) contarPedidos(); };
    const relogio = setInterval(verificar, 60_000);
    document.addEventListener('visibilitychange', verificar);
    return () => { clearInterval(relogio); document.removeEventListener('visibilitychange', verificar); };
  }, [admin, contarPedidos]);

  const iniciar = useCallback(async (token: string) => {
    guardarSessao(token);
    setCarregando(true);
    await recarregar();
  }, [recarregar]);

  const sair = useCallback(async () => {
    try { await supabase.rpc('mlf_sair'); } catch { /* sem internet: sai só deste aparelho */ }
    guardarSessao(null);
    setErro('');
    setUsuario(null);
    setPermissoes([]);
  }, []);

  return <Contexto value={{ usuario, pode, carregando, erro, iniciar, recarregar, sair, pedidos, contarPedidos }}>{children}</Contexto>;
}
