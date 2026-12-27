import { useState, type ReactNode } from 'react';
import { enderecoPublico, linkInvalido, ok, supabase } from '../supabase';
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
  <Campo rotulo="E-mail"><input name="email" type="email" autoComplete="email" required /></Campo>
);

export function Acesso() {
  const [tela, setTela] = useState<'entrar' | 'criar' | 'recuperar'>('entrar');
  const [aviso, setAviso] = useState('');
  const { ocupado, erro, setErro, executar } = useAcao();
  const ir = (t: typeof tela) => { setTela(t); setErro(''); setAviso(''); };

  if (tela === 'entrar') return (
    <Moldura>
      <h1>Entrar</h1>
      <p>Regimento, atas, salão de festas e câmera da frente em um só lugar.</p>
      {linkInvalido && !erro && !aviso && <Aviso>O link do e-mail expirou ou já foi usado. Peça um novo.</Aviso>}
      <Aviso tipo="ok">{aviso}</Aviso>
      <form onSubmit={(e) => {
        const { email, senha } = campos(e);
        executar(() => ok(supabase.auth.signInWithPassword({ email, password: senha })));
      }}>
        <Email />
        <Campo rotulo="Senha"><input name="senha" type="password" autoComplete="current-password" required /></Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>{ocupado ? 'Entrando…' : 'Entrar'}</button>
      </form>
      <button className="texto" onClick={() => ir('recuperar')}>Esqueci minha senha</button>
      <button className="secundario" onClick={() => ir('criar')}>Sou morador e quero me cadastrar</button>
    </Moldura>
  );

  if (tela === 'recuperar') return (
    <Moldura>
      <h1>Recuperar senha</h1>
      <p>Enviaremos um link para você criar uma nova senha.</p>
      <Aviso tipo="ok">{aviso}</Aviso>
      <form onSubmit={async (e) => {
        const { email } = campos(e);
        if (await executar(() => ok(supabase.auth.resetPasswordForEmail(email, { redirectTo: enderecoPublico }))))
          setAviso('Se este e-mail estiver cadastrado, o link chegará em alguns minutos.');
      }}>
        <Email />
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>Enviar link</button>
      </form>
      <button className="texto" onClick={() => ir('entrar')}>Voltar para entrar</button>
    </Moldura>
  );

  return (
    <Moldura>
      <h1>Cadastro de morador</h1>
      <p>A administração confere os dados e libera o seu acesso.</p>
      <form onSubmit={async (e) => {
        const { email, senha, nome, telefone, apartamento, vinculo } = campos(e);
        let entrou = false;
        const certo = await executar(async () => {
          const r = await ok(supabase.auth.signUp({
            email, password: senha,
            options: { emailRedirectTo: enderecoPublico, data: { mlf: { nome, telefone, apartamento, vinculo } } },
          }));
          entrou = Boolean(r.session);
        });
        if (certo && !entrou) {
          setTela('entrar');
          setAviso('Enviamos um link para o seu e-mail. Confirme e depois entre. Se você já tinha um login, entre com a senha atual.');
        }
      }}>
        <CamposCadastro />
        <Email />
        <Campo rotulo="Senha" dica="Pelo menos 8 caracteres.">
          <input name="senha" type="password" autoComplete="new-password" minLength={8} required />
        </Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>{ocupado ? 'Enviando…' : 'Enviar cadastro'}</button>
      </form>
      <button className="texto" onClick={() => ir('entrar')}>Já tenho login</button>
    </Moldura>
  );
}

export function NovaSenha({ aoConcluir }: { aoConcluir: () => void }) {
  const { ocupado, erro, executar } = useAcao();
  return (
    <Moldura>
      <h1>Criar nova senha</h1>
      <form onSubmit={async (e) => {
        const { senha } = campos(e);
        if (await executar(() => ok(supabase.auth.updateUser({ password: senha })))) aoConcluir();
      }}>
        <Campo rotulo="Nova senha" dica="Pelo menos 8 caracteres.">
          <input name="senha" type="password" autoComplete="new-password" minLength={8} required />
        </Campo>
        <Aviso>{erro}</Aviso>
        <button disabled={ocupado}>Salvar senha</button>
      </form>
    </Moldura>
  );
}
