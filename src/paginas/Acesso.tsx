import { useState, type ReactNode } from 'react';
import { ok, supabase } from '../supabase';
import { useSessao } from '../sessao';
import { Aviso, Campo, campos, useAcao } from '../ui';
import { CamposCadastro } from './Cadastro';

export function Moldura({ children }: { children: ReactNode }) {
  return (
    <div className="acesso">
      <div className="acesso-marca"><img src="./logo.png" alt="Nossa Comunidade MLF, Condomínio Morada Larga do Feitosa" /></div>
      <div className="acesso-painel"><div>{children}</div></div>
    </div>
  );
}

const Email = () => (
  <Campo rotulo="E-mail"><input name="email" type="email" autoComplete="email" maxLength={200} required /></Campo>
);

export function Acesso() {
  const { iniciar } = useSessao();
  const [tela, setTela] = useState<'entrar' | 'criar' | 'esqueci'>('entrar');
  const { ocupado, erro, setErro, executar } = useAcao();
  const ir = (t: typeof tela) => { setTela(t); setErro(''); };

  if (tela === 'entrar') return (
    <Moldura>
      <h1>Entrar</h1>
      <p>Regimento, atas, salão de festas e câmera da frente em um só lugar.</p>
      <form onSubmit={(e) => {
        const { email, senha } = campos(e);
        executar(async () => {
          const r = await ok(supabase.rpc('mlf_entrar', { p_email: email, p_senha: senha })) as { token?: string; erro?: string };
          if (!r.token) throw { code: 'P0001', message: r.erro };
          await iniciar(r.token);
        });
      }}>
        <Email />
        <Campo rotulo="Senha"><input name="senha" type="password" autoComplete="current-password" required /></Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <button className="texto" onClick={() => ir('esqueci')}>Esqueci minha senha</button>
      <button className="secundario" onClick={() => ir('criar')}>Sou morador e quero me cadastrar</button>
    </Moldura>
  );

  if (tela === 'esqueci') return (
    <Moldura>
      <h1>Esqueci minha senha</h1>
      <p>Fale com a administração do condomínio. Ela gera uma senha provisória para você, e o sistema pede uma nova assim que você entrar.</p>
      <button onClick={() => ir('entrar')}>Voltar para entrar</button>
    </Moldura>
  );

  return (
    <Moldura>
      <h1>Cadastro de morador</h1>
      <p>A administração confere os dados e libera o seu acesso.</p>
      <form onSubmit={(e) => {
        const c = campos(e);
        executar(async () => iniciar(await ok(supabase.rpc('mlf_cadastrar', {
          p_nome: c.nome, p_telefone: c.telefone, p_apartamento: c.apartamento, p_vinculo: c.vinculo,
          p_email: c.email, p_senha: c.senha,
        })) as string));
      }}>
        <CamposCadastro />
        <Email />
        <Campo rotulo="Crie uma senha" dica="Pelo menos 8 caracteres.">
          <input name="senha" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
        </Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>{ocupado ? 'Enviando…' : 'Enviar cadastro'}</button>
      </form>
      <button className="texto" onClick={() => ir('entrar')}>Já tenho cadastro</button>
    </Moldura>
  );
}

export function FormSenha({ aoSalvar }: { aoSalvar: () => void }) {
  const { ocupado, erro, executar } = useAcao();
  return (
    <form onSubmit={async (e) => {
      const form = e.currentTarget;
      const { atual, nova } = campos(e);
      if (await executar(() => ok(supabase.rpc('mlf_trocar_senha', { p_atual: atual, p_nova: nova })))) {
        form.reset();
        aoSalvar();
      }
    }}>
      <Campo rotulo="Senha atual"><input name="atual" type="password" autoComplete="current-password" required /></Campo>
      <Campo rotulo="Nova senha" dica="Pelo menos 8 caracteres.">
        <input name="nova" type="password" autoComplete="new-password" minLength={8} maxLength={72} required />
      </Campo>
      <Aviso>{erro}</Aviso>
      <button disabled={ocupado}>Salvar nova senha</button>
    </form>
  );
}

export function TrocaObrigatoria() {
  const { recarregar, sair } = useSessao();
  return (
    <Moldura>
      <h1>Crie sua nova senha</h1>
      <p>Você entrou com uma senha provisória. Em "Senha atual", digite a provisória.</p>
      <FormSenha aoSalvar={recarregar} />
      <button className="texto" onClick={sair}>Sair</button>
    </Moldura>
  );
}
