# Gerar e publicar versões

## Configuração mínima

No GitHub, em Settings > Secrets and variables > Actions > **Variables**:

| Variável | Valor |
| --- | --- |
| `VITE_SUPABASE_ANON_KEY` | Chave pública do Supabase (obrigatória) |
| `VITE_PUBLIC_URL` | Endereço do site, usado nos links de e-mail |
| `VITE_SUPABASE_URL` | Só se mudar de projeto no Supabase |
| `PUBLICAR_PAGES` | `true` para publicar o site no GitHub Pages |

Sem `VITE_PUBLIC_URL`, os links de confirmação e de nova senha pedidos pelo aplicativo usam o Site URL do projeto no Supabase, que pode ser de outro sistema.

Para o GitHub Pages, escolha também Settings > Pages > Source > **GitHub Actions**. Em repositório privado, isso exige plano pago. A versão web também pode ir para qualquer hospedagem: basta enviar o conteúdo do arquivo `web`.

## Como gerar

- **Pelo botão:** Actions > Gerar versões > Run workflow. Os arquivos aparecem no fim da página da execução, em Artifacts.
- **Por tag:** `git tag v1.0.0 && git push origin v1.0.0`. Gera tudo e cria uma página em Releases com os arquivos.
- **Versões de teste:** tags `v0.x.y` saem como pré-lançamento e não exigem a chave do Supabase. Sem ela, o aplicativo abre só o aviso de configuração.
- **Push na main:** gera só a versão web.

## Assinar o Android

Sem assinatura própria, o workflow gera um APK de teste. Ele instala, mas a versão seguinte pode exigir desinstalar a anterior. Crie uma chave uma única vez (precisa do Java):

```sh
keytool -genkeypair -v -keystore mlf.keystore -alias mlf -keyalg RSA -keysize 2048 -validity 10000
```

Guarde o arquivo e as senhas em local seguro: sem eles não é possível atualizar o aplicativo. Cadastre em Actions > **Secrets**:

| Secret | Valor |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | Arquivo em base64 |
| `ANDROID_KEYSTORE_PASSWORD` | Senha da keystore |
| `ANDROID_KEY_ALIAS` | `mlf` |
| `ANDROID_KEY_PASSWORD` | Senha da chave |

Para converter em base64 no PowerShell:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("$PWD\mlf.keystore")) | Set-Clipboard
```

Com os secrets, saem o APK assinado e o AAB, formato pedido pela Play Store.

## Assinar o iPhone

A Apple só permite instalar aplicativos assinados, o que exige conta no Apple Developer Program (paga, anual). Sem ela, o workflow gera um IPA sem assinatura, que não instala diretamente.

1. No portal da Apple, registre o identificador `br.com.comunidademlf.app`.
2. Crie um certificado Apple Distribution e exporte como `.p12`.
3. Crie um perfil de provisionamento: App Store (inclui TestFlight) ou Ad Hoc (aparelhos registrados).

| Secret | Valor |
| --- | --- |
| `IOS_CERTIFICATE_P12_BASE64` | Certificado `.p12` em base64 |
| `IOS_CERTIFICATE_PASSWORD` | Senha do `.p12` |
| `IOS_PROVISIONING_PROFILE_BASE64` | Perfil `.mobileprovision` em base64 |

Para perfil Ad Hoc, crie também a **variável** `IOS_EXPORT_METHOD` com o valor `release-testing`.
