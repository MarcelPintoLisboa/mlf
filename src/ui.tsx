import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { mensagem } from './supabase';

/** Carrega dados ao abrir a tela. `carregar` deve ser estável (useCallback ou função fixa). */
export function useDados<T>(carregar: () => Promise<T>) {
  const [dados, setDados] = useState<T>();
  const [erro, setErro] = useState('');
  const [vez, setVez] = useState(0);
  useEffect(() => {
    let atual = true;
    setErro('');
    carregar().then((d) => atual && setDados(d), (e) => atual && setErro(mensagem(e)));
    return () => { atual = false; };
  }, [carregar, vez]);
  return { dados, erro, recarregar: useCallback(() => setVez((v) => v + 1), []) };
}

/** Executa uma ação mostrando andamento e erro. */
export function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  async function executar(acao: () => Promise<unknown>): Promise<boolean> {
    setOcupado(true);
    setErro('');
    try { await acao(); return true; }
    catch (e) { setErro(mensagem(e)); return false; }
    finally { setOcupado(false); }
  }
  return { ocupado, erro, setErro, executar };
}

export const campos = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
};

export function Campo({ rotulo, dica, children }: { rotulo: string; dica?: string; children: ReactNode }) {
  return <label className="campo"><span>{rotulo}</span>{children}{dica && <small>{dica}</small>}</label>;
}

export const Aviso = ({ tipo = 'erro', children }: { tipo?: 'erro' | 'ok' | 'info'; children: ReactNode }) =>
  children ? <p className={`aviso ${tipo}`} role={tipo === 'erro' ? 'alert' : 'status'}>{children}</p> : null;

export function Titulo({ children, apoio }: { children: ReactNode; apoio?: string }) {
  return <header className="titulo"><h1>{children}</h1>{apoio && <p>{apoio}</p>}</header>;
}

export function Estado({ erro, recarregar }: { erro: string; recarregar: () => void }) {
  if (!erro) return <p className="carregando" role="status">Carregando…</p>;
  return <div><Aviso>{erro}</Aviso><button className="secundario" onClick={recarregar}>Tentar de novo</button></div>;
}

const nomesStatus: Record<string, string> = {
  pendente: 'Em análise', aprovado: 'Aprovado', aprovada: 'Aprovada',
  bloqueado: 'Bloqueado', recusada: 'Recusada', cancelada: 'Cancelada',
  aberta: 'Aberta', em_andamento: 'Em andamento', resolvida: 'Resolvida',
};
export const Selo = ({ status }: { status: string }) =>
  <span className={`selo ${status}`}>{nomesStatus[status]}</span>;

export const niveis = { proprietario: 'Proprietário', inquilino: 'Inquilino', dependente: 'Dependente', admin: 'Administrador' };
export const vinculos = { proprietario: 'Proprietário', inquilino: 'Inquilino', dependente: 'Dependente' };

/** Datas do banco vêm como AAAA-MM-DD; o meio-dia evita troca de dia pelo fuso. */
export const formatarData = (iso: string, opcoes: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(`${iso}T12:00`).toLocaleDateString('pt-BR', opcoes);

export const hojeIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Maceio' });
export function somarDias(iso: string, dias: number) {
  const d = new Date(`${iso}T12:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}
