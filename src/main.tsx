import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import '@fontsource/poppins/400.css';
import '@fontsource/poppins/600.css';
import '@fontsource/poppins/800.css';
import './estilo.css';
import { ProvedorSessao } from './sessao';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <HashRouter><ProvedorSessao><App /></ProvedorSessao></HashRouter>,
);
