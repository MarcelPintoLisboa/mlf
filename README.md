# Comunidade MLF

Portal dos moradores do Condomínio Morada Larga do Feitosa: site, aplicativo Android (APK) e iPhone (IPA), a partir do mesmo código.

- **Acesso:** usuários e senhas próprios do condomínio. O morador se cadastra e a administração aprova, bloqueia ou gera nova senha.
- **Documentos:** regimento, atas e outros PDFs, visíveis só para moradores aprovados.
- **Salão de festas:** calendário, uma reserva por dia, limite por apartamento e aprovação.
- **Câmera da frente:** vídeo ao vivo dentro do aplicativo.
- **Gestão:** moradores, reservas, regras do salão e câmeras.

Feito com React, Vite, Capacitor 9 e Supabase. Requer Node 24 ou mais novo.

## Primeira configuração

1. **Banco.** No SQL Editor do Supabase, execute uma vez cada arquivo de `supabase/migrations/`, na ordem do nome. Eles só criam itens com o prefixo `mlf_` (e o bucket `mlf-documentos`).
2. **Chave.** Em Project Settings > API Keys, copie a chave pública (anon ou publishable). Copie `.env.example` para `.env.local` e preencha.
3. **Administrador geral.** Cadastre-se pelo site e execute no SQL Editor:

   ```sql
   update public.mlf_usuarios set status = 'aprovado', papel = 'geral'
   where email = 'seu-email@exemplo.com';
   ```

4. **Câmera.** Siga [docs/camera.md](docs/camera.md).

## Controle de acesso

O sistema não usa o login do Supabase (`auth.users`), que pertence aos outros sistemas do mesmo projeto.

- `mlf_usuarios`: cadastro, papel (`morador`, `admin`, `geral`) e situação.
- `mlf_credenciais`: senhas em bcrypt. Cinco erros seguidos bloqueiam a entrada por 15 minutos.
- `mlf_sessoes`: aparelhos conectados, por 30 dias. Guarda só o hash do código.

As duas últimas não podem ser lidas pela API. Só o administrador geral nomeia, bloqueia ou redefine a senha de outros administradores. Se ele esquecer a própria senha, execute no SQL Editor e troque-a ao entrar:

```sql
update public.mlf_credenciais c
set senha_hash = extensions.crypt('senha-provisoria', extensions.gen_salt('bf', 10)),
    tentativas = 0, bloqueado_ate = null
from public.mlf_usuarios u
where u.id = c.usuario_id and u.papel = 'geral';
```

## Desenvolvimento

```sh
npm install
npm run dev      # site em http://localhost:5173
npm test         # regras e permissões do banco, em um Postgres em memória
npm run build    # gera a versão web em dist/
npm run icones   # refaz os ícones a partir do logo
```

## Gerar as versões

O workflow `Gerar versões` faz tudo no GitHub, sem Android Studio nem Mac. Veja [docs/publicacao.md](docs/publicacao.md).
