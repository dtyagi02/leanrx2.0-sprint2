// Lets the admin app run on its own (npm run dev:admin) without the host
// shell - handy while building it in isolation.
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import AdminApp from './AdminApp.jsx';
import '@shared/styles.css';

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AdminApp />
  </BrowserRouter>
);
