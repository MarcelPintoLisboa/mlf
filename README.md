# Comunidade MLF

Portal dos moradores do Condomínio Morada Larga do Feitosa: site, aplicativo Android (APK) e iPhone (IPA), a partir do mesmo código.

- **Acesso:** usuários e senhas próprios do condomínio. O morador se cadastra e a administração aprova, bloqueia ou gera nova senha.
- **Documentos:** regimento, atas e outros PDFs, visíveis só para moradores aprovados.
- **Salão de festas:** calendário, uma reserva por dia, limite por apartamento e aprovação.
- **Livro de ocorrências:** o morador registra com fotos, áudios ou vídeos; a administração responde e acompanha a situação.
- **Festas:** a administração cadastra as festas do condomínio com valor e link de pagamento.
- **Câmera da frente:** vídeo ao vivo dentro do aplicativo.
- **Gestão:** moradores, reservas, regras do salão e câmeras.

Feito com React, Vite, Capacitor 9 e Supabase. Requer Node 24 ou mais novo.

## Primeira configuração

1. **Banco.** No SQL Editor do Supabase, execute uma vez cada arquivo de `supabase/migrations/`, na ordem do nome. Eles só criam itens com o prefixo `mlf_` (e os buckets `mlf-documentos` e `mlf-ocorrencias`).
2. **Chave.** Em Project Settings > API Keys, copie a chave pública (anon ou publishable). Copie `.env.example` para `.env.local` e preencha.
3. **Administrador geral.** Execute no SQL Editor. O resultado é uma senha provisória, trocada no primeiro acesso:

   ```sql
   select public.mlf_int_definir_geral('seu-email@exemplo.com') as senha_provisoria;
   ```

4. **Câmera.** Em Gestão > Câmeras, gere um código e abra o conector em um computador do condomínio. Detalhes em [docs/camera.md](docs/camera.md).

## Controle de acesso

O sistema não usa o login do Supabase (`auth.users`), que pertence aos outros sistemas do mesmo projeto.

- `mlf_usuarios`: cadastro, papel (`morador`, `admin`, `geral`) e situação.
- `mlf_permissoes`: o que cada nível (proprietário, inquilino, dependente, administrador) pode fazer. Edita-se em Gestão > Níveis. Moradores nunca recebem permissão de gestão.
- `mlf_credenciais`: senhas em bcrypt. Cinco erros seguidos bloqueiam a entrada por 15 minutos.
- `mlf_sessoes`: aparelhos conectados, por 30 dias. Guarda só o hash do código.

Credenciais e sessões não podem ser lidas pela API. Só o administrador geral nomeia, bloqueia ou redefine a senha de outros administradores. Se ele esquecer a própria senha, repita o comando do passo 3 da configuração.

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
