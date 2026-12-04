import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { DockApp } from './DockApp';
import './styles.css';

const dockMode = new URLSearchParams(window.location.search).get('dock') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
	<React.StrictMode>{dockMode ? <DockApp /> : <App />}</React.StrictMode>
);
