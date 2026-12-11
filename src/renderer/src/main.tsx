import React from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App.js';
import { CalculatorWindow } from './CalculatorWindow.js';
import './styles.css';
import './refresh.css';
import './shell.css';
import './menus-panels.css';
import './panel-docking.css';
import './inventory-details.css';
import './loupedeck-preview.css';
// Loaded last so the shared picker, menu and file-row looks win ties with older rules.
import './ui/picker.css';
import './ui/file-row.css';
import './cable-mode.css';
// The app-wide design language (tokens, buttons, inputs, dialogs).
import './ui/design.css';
// Brand gradient (PR 102). Must load after design.css.
import './ui/brand.css';
import './ui/ease.css';
import { installGlide } from './ui/glide.js';

installGlide();

const container = document.getElementById('root');
if (!container) throw new Error('root element missing');

// The calculator can live in a window of its own; that window loads this same
// page with `#calculator?<setup>` and shows only the calculator.
const hash = window.location.hash;
const calculatorQuery = hash.startsWith('#calculator') ? hash.slice('#calculator'.length).replace(/^\?/, '') : null;

createRoot(container).render(
  <React.StrictMode>
    {calculatorQuery !== null ? <CalculatorWindow initialQuery={calculatorQuery} /> : <App />}
  </React.StrictMode>,
);
