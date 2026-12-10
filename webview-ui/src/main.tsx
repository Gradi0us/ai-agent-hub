import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@vscode/codicons/dist/codicon.css';
import './styles.css';
import App from './App';
import QuickPanel from './views/QuickPanel';

const viewName = document.body.dataset.view ?? new URLSearchParams(location.search).get('view');
const View = viewName === 'quick' ? QuickPanel : App;
createRoot(document.getElementById('root')!).render(<StrictMode><View /></StrictMode>);
