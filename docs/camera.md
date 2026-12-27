# Câmera da frente

Câmeras IP e DVRs transmitem em RTSP, que navegadores e celulares não abrem. É preciso um conversor para HLS, e o endereço final deve usar HTTPS.

## Caminho sugerido: MediaMTX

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
