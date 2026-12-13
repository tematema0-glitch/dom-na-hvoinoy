import '@fontsource-variable/inter'
import './style.css'
import { createRoot } from 'react-dom/client'
import App from './app'
import { hostedStudio } from './serverSync'
import './pipeRibbon.css'
import './cad.css'
createRoot(document.getElementById('root')!).render(<App/>)
if(import.meta.env.PROD && !hostedStudio && 'serviceWorker' in navigator)window.addEventListener('load',()=>{void navigator.serviceWorker.register('./sw.js').catch(()=>{})})
