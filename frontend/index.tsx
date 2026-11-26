import './vertex-ai-proxy-interceptor.js';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { CurrencyProvider } from './contexts/CurrencyContext';
import { InviteAccessGate } from './components/InviteAccessGate';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <InviteAccessGate>
      <CurrencyProvider>
        <App />
      </CurrencyProvider>
    </InviteAccessGate>
  </React.StrictMode>
);
