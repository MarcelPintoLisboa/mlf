import { createClient } from '@supabase/supabase-js';

const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configurado = Boolean(chave);

// O condomínio tem usuários e sessões próprios (tabelas mlf_), separados do login do
// Supabase. O código da sessão vai em um cabeçalho, conferido pelo banco a cada pedido.
const CHAVE_SESSAO = 'mlf_sessao';
let sessao = localStorage.getItem(CHAVE_SESSAO);
export const temSessao = () => sessao !== null;
export function guardarSessao(token: string | null) {
  sessao = token;
  if (token) localStorage.setItem(CHAVE_SESSAO, token);
  else localStorage.removeItem(CHAVE_SESSAO);
}

export const apiUrl: string = import.meta.env.VITE_SUPABASE_URL || 'https://eoowbybfrbmjxcjfniuu.supabase.co';
export const apiChave = chave || 'nao-configurada';
export const supabase = createClient(
  apiUrl,
  apiChave,
  {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (url, opcoes) => {
        const headers = new Headers(opcoes?.headers);
        if (sessao) headers.set('x-mlf-sessao', sessao);
        return fetch(url, { ...opcoes, headers });
      },
    },
  },
);

export interface Usuario {
  id: string; nome: string; telefone: string; apartamento: string; email: string;
  vinculo: 'proprietario' | 'inquilino' | 'dependente';
  papel: 'morador' | 'admin' | 'geral';
  status: 'pendente' | 'aprovado' | 'bloqueado';
  trocar_senha: boolean;
  criado_em: string;
}
export type Permissao = 'ver_documentos' | 'reservar' | 'ver_camera' | 'ver_festas' | 'registrar_ocorrencia'
  | 'publicar_documentos' | 'gerir_reservas' | 'gerir_usuarios' | 'gerir_cameras' | 'gerir_festas' | 'gerir_ocorrencias';
export interface Documento {
  id: string; tipo: 'regimento' | 'ata' | 'outro'; titulo: string; data_documento: string; caminho: string;
}
export interface Reserva {
  id: string; morador_id: string; apartamento: string; data: string; convidados: number;
  observacao: string | null; motivo: string | null;
  status: 'pendente' | 'aprovada' | 'recusada' | 'cancelada';
}
export interface Configuracao {
  salao_capacidade: number; salao_regras: string; antecedencia_min_dias: number;
  antecedencia_max_dias: number; max_reservas_ativas: number; exige_aprovacao: boolean;
}
export interface Festa {
  id: string; titulo: string; data: string; horario: string | null; local: string | null; descricao: string | null;
  valor: number | null; link_pagamento: string | null; pagar_ate: string | null; publicada: boolean;
}
export interface Ocorrencia {
  id: string; numero: number; nome: string; apartamento: string; telefone: string; email: string; descricao: string;
  status: 'aberta' | 'em_andamento' | 'resolvida'; resposta: string | null; criado_em: string;
  anexos: { caminho: string; nome: string }[];
}
export interface Camera {
  id: string; nome: string; tipo: 'hls' | 'pagina'; url: string;
  usuario: string | null; senha: string | null; ativa: boolean;
  /** Último sinal do conector; nulo em câmeras cadastradas à mão. */
  visto_em: string | null;
}

export function mensagem(e: unknown): string {
  const erro = e as { code?: string; message?: string };
  if (erro.code === 'P0001' && erro.message) return erro.message; // regra do nosso banco
  if (erro.code === 'PGRST202') return 'O banco de dados está desatualizado. Execute no Supabase os arquivos SQL pendentes.';
  if (/fetch|network/i.test(erro.message ?? '')) return 'Sem conexão. Verifique sua internet e tente de novo.';
  return 'Não foi possível concluir. Tente de novo em instantes.';
}

/** Devolve os dados da consulta ou lança o erro do Supabase. */
export async function ok<R extends { data: unknown; error: unknown }>(consulta: PromiseLike<R>) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data as NonNullable<R['data']>;
}
