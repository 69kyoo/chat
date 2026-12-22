import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { LazyMotion, MotionConfig } from 'motion/react'
import { BrowserRouter } from 'react-router'
import './index.css'
import { App } from './App'
import { features, spring } from './lib/motion'
import { trackPointer } from './lib/pointer'
import { init } from './store/app'

init()
trackPointer()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LazyMotion features={features} strict><MotionConfig reducedMotion="user" transition={spring}><BrowserRouter><App /></BrowserRouter></MotionConfig></LazyMotion>
  </StrictMode>,
)
