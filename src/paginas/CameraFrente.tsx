import { useEffect, useRef, useState } from 'react';
import { ok, supabase, type Camera } from '../supabase';
import { Aviso, Estado, Titulo, useDados } from '../ui';

const carregar = async () =>
  await ok(supabase.from('mlf_cameras').select('*').eq('ativa', true).order('criado_em')) as Camera[];

function Video({ camera }: { camera: Camera }) {
  const video = useRef<HTMLVideoElement>(null);
  const [estado, setEstado] = useState<'conectando' | 'ao vivo' | 'erro'>('conectando');
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    const elemento = video.current!;
    let encerrar = () => {};
    let ativo = true;
    setEstado('conectando');
    const falhou = () => ativo && setEstado('erro');
    elemento.addEventListener('error', falhou);
    import('hls.js').then(({ default: Hls }) => {
      if (!ativo) return;
      if (Hls.isSupported()) {
        const credencial = camera.usuario
          ? 'Basic ' + btoa(String.fromCharCode(...new TextEncoder().encode(`${camera.usuario}:${camera.senha ?? ''}`)))
          : '';
        const hls = new Hls({
          liveSyncDurationCount: 2,
          xhrSetup: (xhr) => { if (credencial) xhr.setRequestHeader('Authorization', credencial); },
        });
        hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) { hls.destroy(); falhou(); } });
        hls.loadSource(camera.url);
        hls.attachMedia(elemento);
        encerrar = () => hls.destroy();
      } else if (!camera.usuario && elemento.canPlayType('application/vnd.apple.mpegurl')) {
        elemento.src = camera.url; // iPhones antigos
        encerrar = () => { elemento.removeAttribute('src'); elemento.load(); };
      } else falhou();
    }, falhou);
    return () => { ativo = false; elemento.removeEventListener('error', falhou); encerrar(); };
  }, [camera, tentativa]);

  return <>
    <div className="video">
      <video ref={video} autoPlay muted playsInline controls onPlaying={() => setEstado('ao vivo')} aria-label={camera.nome} />
      {estado === 'conectando' && <p role="status">Conectando à câmera…</p>}
      {estado === 'ao vivo' && <span className="ao-vivo">Ao vivo</span>}
    </div>
    {estado === 'erro' && <>
      <Aviso>A câmera não respondeu. Ela pode estar desligada ou sem internet.</Aviso>
      <button onClick={() => setTentativa((t) => t + 1)}>Tentar de novo</button>
    </>}
  </>;
}

export default function CameraFrente() {
  const { dados, erro, recarregar } = useDados(carregar);
  return <>
    <Titulo apoio="Imagem de uso exclusivo dos moradores. Não compartilhe gravações.">Câmera da frente</Titulo>
    {!dados ? <Estado erro={erro} recarregar={recarregar} />
      : !dados.length ? <Aviso tipo="info">A câmera ainda não foi configurada pela administração.</Aviso>
      : dados.map((c) => (
        <section key={c.id} className="grupo">
          <h2>{c.nome}</h2>
          {c.tipo === 'hls' ? <Video camera={c} />
            : <div className="video"><iframe src={c.url} title={c.nome} allow="autoplay; fullscreen" sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" /></div>}
        </section>
      ))}
  </>;
}
