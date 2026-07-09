import { Outlet, useLocation } from 'react-router-dom'
import { motion } from 'framer-motion'
import WorkNav from '@/workspace/WorkNav'
import BgGenBar from '@/workspace/BgGenBar'
// ОТКЛЮЧЕНО: подписки «Для организаций» (вернуть при включении фичи)
// import { useEffect } from 'react'
// import { useStudio } from '@/workspace/studioStore'
// import { syncSubLeft } from '@/lib/subscription'

/* Постоянный каркас рабочей платформы.
   WorkNav рендерится ОДИН раз и переживает переходы между разделами — поэтому активный
   индикатор в меню плавно «переезжает» к новому пункту (layoutId), а не перерисовывается.
   Контент страницы (Outlet) при каждом переключении мягко прогружается фейдом.
   Фейд только по opacity (без transform) — чтобы не ломать position:fixed оверлеи генерации. */
export default function AppLayout() {
  const { pathname } = useLocation()
  const fullscreen = pathname === '/app/chat' // чат — полноэкранная рабочая область без верхней панели
  // ОТКЛЮЧЕНО: синк остатка лимита подписки «Для организаций» (subLeft в сторе остаётся 0)
  // const setSubLeft = useStudio((s) => s.setSubLeft)
  // useEffect(() => { syncSubLeft(setSubLeft) }, []) // eslint-disable-line
  return (
    <>
      {!fullscreen && <WorkNav />}
      <motion.div
        key={pathname}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.22, ease: 'easeOut' }}
      >
        <Outlet />
      </motion.div>
      {/* плашка фоновой генерации — переживает переходы между разделами */}
      <BgGenBar />
    </>
  )
}
