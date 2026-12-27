import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/800.css';
import './estilo.css';
import { supabase } from './supabase';
import { ProvedorSessao } from './sessao';
import App from './App';

// Espera o Supabase ler o link do e-mail antes que o roteador assuma o endereço.
supabase.auth.getSession().finally(() => {
  createRoot(document.getElementById('root')!).render(
    <HashRouter><ProvedorSessao><App /></ProvedorSessao></HashRouter>,
  );
});
