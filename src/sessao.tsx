import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { guardarSessao, mensagem, ok, supabase, temSessao, type Usuario } from './supabase';

interface Sessao {
  usuario: Usuario | null;
  carregando: boolean;
  erro: string;
  iniciar: (token: string) => Promise<void>;
  recarregar: () => Promise<void>;
  sair: () => Promise<void>;
}
const Contexto = createContext<Sessao>(null!);
export const useSessao = () => useContext(Contexto);

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [carregando, setCarregando] = useState(temSessao);
  const [erro, setErro] = useState('');

  const recarregar = useCallback(async () => {
    setErro('');
    try {
      const [eu] = await ok(supabase.rpc('mlf_meu_cadastro')) as Usuario[];
      if (!eu) guardarSessao(null); // sessão vencida ou encerrada pela administração
      setUsuario(eu ?? null);
    } catch (e) { setErro(mensagem(e)); }
    setCarregando(false);
  }, []);
  useEffect(() => { if (temSessao()) recarregar(); }, [recarregar]);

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
  }, []);

  return <Contexto value={{ usuario, carregando, erro, iniciar, recarregar, sair }}>{children}</Contexto>;
}
