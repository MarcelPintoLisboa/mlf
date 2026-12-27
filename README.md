# Comunidade MLF

Portal dos moradores do Condomínio Morada Larga do Feitosa: site, aplicativo Android (APK) e iPhone (IPA), a partir do mesmo código.

- **Acesso:** o morador se cadastra e a administração aprova, bloqueia ou promove.
- **Documentos:** regimento, atas e outros PDFs, visíveis só para moradores aprovados.
- **Salão de festas:** calendário, uma reserva por dia, limite por apartamento e aprovação.
- **Câmera da frente:** vídeo ao vivo dentro do aplicativo.
- **Gestão:** moradores, reservas, regras do salão e câmeras.

Feito com React, Vite, Capacitor 9 e Supabase. Requer Node 24 ou mais novo.

## Primeira configuração

1. **Banco.** No Supabase, abra o SQL Editor, cole o conteúdo de `supabase/migrations/20261227000000_mlf_inicial.sql` e execute uma vez. Ele só cria itens com o prefixo `mlf_` (e o bucket `mlf-documentos`).
2. **Chave.** Em Project Settings > API Keys, copie a chave pública (anon ou publishable). Copie `.env.example` para `.env.local` e preencha.
3. **E-mails.** Em Authentication > URL Configuration, inclua o endereço do site em Redirect URLs. Para testar localmente, inclua também `http://localhost:5173/`.
4. **Primeiro administrador.** Cadastre-se pelo aplicativo, entre uma vez e execute no SQL Editor:

   ```sql
   update public.mlf_moradores set status = 'aprovado', papel = 'admin'
   where email = 'seu-email@exemplo.com';
   ```

5. **Câmera.** Siga [docs/camera.md](docs/camera.md).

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
