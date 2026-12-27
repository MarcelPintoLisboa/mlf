import { createClient } from '@supabase/supabase-js';
import { Capacitor } from '@capacitor/core';

const chave = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const configurado = Boolean(chave);

// Lido antes de criar o cliente, que limpa o endereço ao processar o link do e-mail.
const parametros = new URLSearchParams(location.hash.slice(1));
export const abriuRecuperacao = parametros.get('type') === 'recovery';
export const linkInvalido = parametros.has('error_code');

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL || 'https://eoowbybfrbmjxcjfniuu.supabase.co',
  chave || 'nao-configurada',
);

// Links de e-mail sempre abrem no site, mesmo quando pedidos pelo aplicativo.
export const enderecoPublico: string | undefined =
  import.meta.env.VITE_PUBLIC_URL ||
  (Capacitor.isNativePlatform() ? undefined : location.origin + location.pathname);

export interface Morador {
  id: string; nome: string; telefone: string; apartamento: string; email: string;
  vinculo: 'proprietario' | 'inquilino' | 'dependente';
  papel: 'morador' | 'admin';
  status: 'pendente' | 'aprovado' | 'bloqueado';
  criado_em: string;
}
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
export interface Camera {
  id: string; nome: string; tipo: 'hls' | 'pagina'; url: string;
  usuario: string | null; senha: string | null; ativa: boolean;
}

const errosDeAcesso: Record<string, string> = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_not_confirmed: 'Confirme seu e-mail pelo link que enviamos antes de entrar.',
  user_already_exists: 'Este e-mail já tem um login. Entre com a senha atual.',
  email_exists: 'Este e-mail já tem um login. Entre com a senha atual.',
  weak_password: 'Senha fraca. Use pelo menos 8 caracteres, com letras e números.',
  same_password: 'A nova senha precisa ser diferente da atual.',
  over_email_send_rate_limit: 'Muitos e-mails enviados. Aguarde alguns minutos.',
  over_request_rate_limit: 'Muitas tentativas. Aguarde alguns minutos.',
  signup_disabled: 'Novos cadastros estão desativados. Fale com a administração.',
};

export function mensagem(e: unknown): string {
  const erro = e as { code?: string; message?: string };
  if (erro.code && errosDeAcesso[erro.code]) return errosDeAcesso[erro.code];
  if (erro.code === 'P0001' && erro.message) return erro.message; // regra do nosso banco
  if (/fetch|network/i.test(erro.message ?? '')) return 'Sem conexão. Verifique sua internet e tente de novo.';
  return 'Não foi possível concluir. Tente de novo em instantes.';
}

/** Devolve os dados da consulta ou lança o erro do Supabase. */
export async function ok<R extends { data: unknown; error: unknown }>(consulta: PromiseLike<R>) {
  const { data, error } = await consulta;
  if (error) throw error;
  return data as NonNullable<R['data']>;
}
