import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import FacePreview from './components/FacePreview.jsx';
import './App.css';

const preview = new URLSearchParams(window.location.search).has('preview');
createRoot(document.getElementById('root')).render(preview ? <FacePreview /> : <App />);
