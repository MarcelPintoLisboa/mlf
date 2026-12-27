import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@supabase/supabase-js';
import { mensagem, ok, supabase, type Morador } from './supabase';

interface Sessao {
  usuario: User | null;
  morador: Morador | null;
  carregando: boolean;
  erro: string;
  recarregar: () => Promise<void>;
}
const Contexto = createContext<Sessao>(null!);
export const useSessao = () => useContext(Contexto);

async function buscarMorador(usuario: User): Promise<Morador | null> {
  const buscar = async () =>
    (await ok(supabase.from('mlf_moradores').select('*').eq('id', usuario.id)))[0] as Morador | undefined;
  const existente = await buscar();
  if (existente) return existente;
  // Primeiro acesso: usa os dados informados na criação da conta.
  const d = usuario.user_metadata?.mlf;
  if (!d) return null;
  await ok(supabase.rpc('mlf_cadastrar', {
    p_nome: d.nome, p_telefone: d.telefone, p_apartamento: d.apartamento, p_vinculo: d.vinculo,
  }));
  return (await buscar()) ?? null;
}

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<User | null>(null);
  const [morador, setMorador] = useState<Morador | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_evento, sessao) => {
      const novo = sessao?.user ?? null;
      // Mantém a referência quando só o token foi renovado, para não recarregar a tela.
      setUsuario((atual) => (atual?.id === novo?.id ? atual : novo));
      if (!novo) { setMorador(null); setCarregando(false); }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const recarregar = useCallback(async () => {
    if (!usuario) return;
    setErro('');
    try { setMorador(await buscarMorador(usuario)); }
    catch (e) { setErro(mensagem(e)); }
  }, [usuario]);

  useEffect(() => {
    if (!usuario) return;
    let atual = true;
    setCarregando(true);
    setErro('');
    buscarMorador(usuario)
      .then((m) => atual && setMorador(m), (e) => atual && setErro(mensagem(e)))
      .finally(() => atual && setCarregando(false));
    return () => { atual = false; };
  }, [usuario]);

  return <Contexto value={{ usuario, morador, carregando, erro, recarregar }}>{children}</Contexto>;
}
