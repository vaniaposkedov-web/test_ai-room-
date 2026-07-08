import { useEffect, lazy, Suspense } from 'react'
import { Routes, Route, useLocation, Navigate } from 'react-router-dom'
import { MotionConfig } from 'framer-motion'
import { ModalProvider } from '@/components/ModalProvider'
import Landing from '@/pages/Landing'
/* Страницы платформы и админки — ленивыми чанками: лендинг (первый экран) грузится быстро,
   тяжёлые инструменты подтягиваются при заходе в них */
const ToolSelect = lazy(() => import('@/pages/ToolSelect'))
const Infographics = lazy(() => import('@/pages/Infographics'))
const ProductCard = lazy(() => import('@/pages/ProductCard'))
const PhotoModel = lazy(() => import('@/pages/PhotoModel'))
const GptDescription = lazy(() => import('@/pages/GptDescription'))
const VideoAnimation = lazy(() => import('@/pages/VideoAnimation'))
const WhiteBg = lazy(() => import('@/pages/WhiteBg'))
const Generation = lazy(() => import('@/pages/Generation'))
const PhotoEffects = lazy(() => import('@/pages/PhotoEffects'))
const TrendsAnalysis = lazy(() => import('@/pages/TrendsAnalysis'))
const LogoCreation = lazy(() => import('@/pages/LogoCreation'))
const Admin = lazy(() => import('@/pages/Admin'))
const Privacy = lazy(() => import('@/pages/Privacy'))
const Terms = lazy(() => import('@/pages/Terms'))
const Billing = lazy(() => import('@/pages/Billing'))
const Profile = lazy(() => import('@/pages/Profile'))
const Chat = lazy(() => import('@/pages/Chat'))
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
      <Suspense fallback={<div className="min-h-screen bg-[#1c1c1c]" />}>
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
      </Suspense>
    </ModalProvider>
    </MotionConfig>
  )
}
