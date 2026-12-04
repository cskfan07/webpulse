import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/global.css';
import './styles/engine.css';
import './styles/products.css';
import './styles/responsive.css';
createRoot(document.getElementById('root')!).render(<App />);
