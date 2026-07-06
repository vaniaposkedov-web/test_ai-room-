import { useEffect } from 'react'
import { Routes, Route, useLocation, Navigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { ModalProvider } from '@/components/ModalProvider'
import Landing from '@/pages/Landing'
import ToolSelect from '@/pages/ToolSelect'
import Infographics from '@/pages/Infographics'
import ProductCard from '@/pages/ProductCard'
import PhotoModel from '@/pages/PhotoModel'
import GptDescription from '@/pages/GptDescription'
import VideoAnimation from '@/pages/VideoAnimation'
import WhiteBg from '@/pages/WhiteBg'
import Generation from '@/pages/Generation'
import PhotoEffects from '@/pages/PhotoEffects'
import TrendsAnalysis from '@/pages/TrendsAnalysis'
import LogoCreation from '@/pages/LogoCreation'
import Admin from '@/pages/Admin'
import Privacy from '@/pages/Privacy'
import Terms from '@/pages/Terms'
import Billing from '@/pages/Billing'
import Profile from '@/pages/Profile'
import Chat from '@/pages/Chat'
// ОТКЛЮЧЕНО: подписки «Для организаций»
// import Subscription from '@/pages/Subscription'
import AppLayout from '@/workspace/AppLayout'
import { loadSettings } from '@/workspace/settings'
import { initYandexMetrika, ymHit } from '@/lib/ym'
import { useAuth } from '@/lib/auth'
import { loadServerConfig } from '@/lib/config'

/* Лендинг — только для гостей: авторизованный пользователь сразу попадает
   в рабочую платформу (/app), как принято для продуктовых сервисов. */
function LandingGate() {
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  if (!ready) return null // мгновенная проверка сохранённой сессии
  return user ? <Navigate to="/app" replace /> : <Landing />
}

/* Рабочая платформа — только для авторизованных: гостя ведём на вход. */
function RequireAuth({ children }: { children: React.ReactNode }) {
  const user = useAuth((s) => s.user)
  const ready = useAuth((s) => s.ready)
  if (!ready) return null
  return user ? <>{children}</> : <Navigate to="/?auth=login" replace />
}

export default function App() {
  const location = useLocation()

  // Яндекс.Метрика: подключение по ID из настроек админки
  useEffect(() => { initYandexMetrika(loadSettings().ym) }, [])
  // восстановление сессии по сохранённому токену + общий конфиг генераций
  useEffect(() => { useAuth.getState().init(); loadServerConfig() }, [])
  // сброс прокрутки наверх + хит метрики при смене маршрута
  useEffect(() => { window.scrollTo({ top: 0 }); ymHit(location.pathname + location.search) }, [location.pathname, location.search])

  return (
    <MotionConfig reducedMotion="user">
    <ModalProvider>
      <Routes>
        <Route path="/" element={<LandingGate />} />
        <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
          <Route path="/app" element={<ToolSelect />} />
          <Route path="/app/create" element={<Infographics />} />
          <Route path="/app/card" element={<ProductCard />} />
          <Route path="/app/model" element={<PhotoModel />} />
          <Route path="/app/description" element={<GptDescription />} />
          <Route path="/app/video" element={<VideoAnimation />} />
          <Route path="/app/whitebg" element={<WhiteBg />} />
          <Route path="/app/generate" element={<Generation />} />
          <Route path="/app/effects" element={<PhotoEffects />} />
          <Route path="/app/trends" element={<TrendsAnalysis />} />
          <Route path="/app/logo" element={<LogoCreation />} />
          <Route path="/app/chat" element={<Chat />} />
          <Route path="/app/billing" element={<Billing />} />
          {/* ОТКЛЮЧЕНО: <Route path="/app/subscription" element={<Subscription />} /> */}
          <Route path="/app/profile" element={<Profile />} />
        </Route>
        <Route path="/admin" element={<Admin />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
      </Routes>
    </ModalProvider>
    </MotionConfig>
  )
}
