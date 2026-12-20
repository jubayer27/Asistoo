import { createRoot } from 'react-dom/client'
import { App } from './App'
import { Talk } from './Talk'
import './styles.css'

createRoot(document.getElementById('root')!).render(location.hash === '#talk' ? <Talk /> : <App />)
