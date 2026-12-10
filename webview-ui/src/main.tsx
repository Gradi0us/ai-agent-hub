import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@vscode/codicons/dist/codicon.css';
import './styles.css';
import App from './App';
import QuickPanel from './views/QuickPanel';

const View = document.body.dataset.view === 'quick' ? QuickPanel : App;
createRoot(document.getElementById('root')!).render(<StrictMode><View /></StrictMode>);
