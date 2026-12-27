import { Capacitor } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { ok, supabase } from './supabase';

/** Abre um arquivo de um bucket privado por um link que vale 5 minutos. */
export async function abrirArquivo(bucket: string, caminho: string) {
  // A aba precisa abrir no clique; depois da espera o navegador a bloquearia.
  const nativo = Capacitor.isNativePlatform();
  const aba = nativo ? null : window.open('', '_blank');
  try {
    const { signedUrl } = await ok(supabase.storage.from(bucket).createSignedUrl(caminho, 300));
    if (nativo) await Browser.open({ url: signedUrl });
    else if (aba) aba.location.href = signedUrl;
    else location.href = signedUrl;
  } catch (e) { aba?.close(); throw e; }
}
