import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import StudentApp from './StudentApp.jsx';
import '@shared/styles.css';

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <StudentApp />
  </BrowserRouter>
);
