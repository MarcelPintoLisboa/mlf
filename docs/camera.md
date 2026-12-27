# Câmera da frente

Câmeras IP e DVRs transmitem em RTSP, que navegadores e celulares não abrem. É preciso um conversor para HLS, e o endereço final deve usar HTTPS.

## Conectar com código

Precisa de um computador com Windows 10 ou 11, sempre ligado e na mesma rede da câmera ou do gravador.

1. Nesse computador, entre no site como administrador e abra Gestão > Câmeras.
2. Clique em Gerar código e em Baixar conector.
3. Abra o arquivo, escolha a marca e a câmera e digite o usuário e a senha dela.

O conector ([conectar-camera.ps1](../public/conector/conectar-camera.ps1)) baixa o MediaMTX e o cloudflared em versões fixas, conferidas por hash, converte o vídeo e abre um túnel, sem mexer no roteador. A cada minuto, informa o endereço ao sistema. Volta quando o mesmo usuário entra no Windows.

- A senha da câmera fica só nesse computador, cifrada pelo Windows. Os moradores recebem outra senha, trocada a cada início.
- Excluir a câmera na Gestão desliga o conector.
- O túnel gratuito da Cloudflare (trycloudflare.com) é para testes e não tem garantia de funcionamento. Para uso permanente, crie um túnel com domínio próprio apontando para `http://127.0.0.1:18888` e execute o conector com `-UrlPublica https://camera.seu-dominio.com.br`. Confira se os termos do serviço permitem vídeo.
- Cada computador atende uma câmera.

O código QR impresso na câmera serve só para o aplicativo do fabricante.

## Configuração manual: MediaMTX

O [MediaMTX](https://github.com/bluenviron/mediamtx) é gratuito e roda em um computador ligado na rede do condomínio. Exemplo de `mediamtx.yml`:

```yaml
authInternalUsers:
  - user: moradores
    pass: troque-esta-senha
    permissions:
      - action: read
        path: frente

rtsp: no
rtmp: no
webrtc: no
srt: no
hls: yes
hlsAddress: 127.0.0.1:8888

paths:
  frente:
    source: rtsp://usuario:senha@192.168.0.50:554/caminho-do-fabricante
    sourceOnDemand: yes
```

O caminho RTSP depende da marca da câmera. Configure-a para vídeo H.264, porque nem todo celular reproduz H.265.

Para ter HTTPS sem abrir portas no roteador, use um túnel, como o Cloudflare Tunnel, apontando para `http://127.0.0.1:8888`. Confira antes se os termos do serviço escolhido permitem vídeo.

Depois, em Gestão > Câmeras, cadastre:

- Tipo: Vídeo HLS
- Endereço: `https://camera.seu-dominio.com.br/frente/index.m3u8`
- Usuário e senha: os do arquivo acima

## Segurança

- Não exponha a câmera ou o DVR direto na internet.
- O aplicativo de cada morador aprovado recebe o usuário e a senha do vídeo. Por isso, use a conta que só assiste, nunca a senha da câmera. Troque-a quando bloquear alguém.
- A opção Página do fabricante mostra a página dentro do aplicativo, mas quem tiver o endereço pode abri-la fora dele.
- A imagem mostra pessoas. Convém aprovar em assembleia quem pode ver e com qual finalidade (LGPD).
