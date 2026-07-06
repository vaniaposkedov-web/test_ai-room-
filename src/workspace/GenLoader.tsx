import { motion } from 'framer-motion'

/**
 * Анимированный AI-лоадер генерации: вращающееся градиентное кольцо (conic-gradient
 * с radial-маской), встречно крутящийся пунктир, орбитальные частицы и пульсирующее ядро.
 * Без центральной иконки — только кольца, частицы и мягкое свечение в центре.
 */
export default function GenLoader({ size = 116 }: { size?: number }) {
  return (
    <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
      {/* вращающееся градиентное кольцо */}
      <motion.div
        className="absolute inset-0 rounded-full"
        style={{
          background: 'conic-gradient(from 0deg, rgba(245,200,0,0) 0deg, rgba(245,200,0,0) 140deg, #F5C800 320deg, #F5C800 360deg)',
          WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 5px))',
          mask: 'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 5px))',
        }}
        animate={{ rotate: 360 }}
        transition={{ duration: 1.3, repeat: Infinity, ease: 'linear' }}
      />
      {/* встречный пунктир */}
      <motion.div
        className="absolute rounded-full border-2 border-dashed border-[#F5C800]/25"
        style={{ inset: 12 }}
        animate={{ rotate: -360 }}
        transition={{ duration: 7, repeat: Infinity, ease: 'linear' }}
      />
      {/* орбитальные частицы */}
      <motion.div className="absolute inset-0" animate={{ rotate: 360 }} transition={{ duration: 2.4, repeat: Infinity, ease: 'linear' }}>
        <span className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-[#F5C800]" style={{ boxShadow: '0 0 12px 2px rgba(245,200,0,0.8)' }} />
      </motion.div>
      <motion.div className="absolute inset-0" animate={{ rotate: -360 }} transition={{ duration: 3.4, repeat: Infinity, ease: 'linear' }}>
        <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1.5 h-1.5 rounded-full bg-white/70" />
      </motion.div>
      {/* пульсирующее свечение в центре (без иконки) */}
      <motion.div
        animate={{ scale: [1, 1.18, 1], opacity: [0.55, 1, 0.55], boxShadow: ['0 0 8px rgba(245,200,0,0.25)', '0 0 30px rgba(245,200,0,0.6)', '0 0 8px rgba(245,200,0,0.25)'] }}
        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        className="relative z-10 rounded-full bg-[#F5C800]/15 border border-[#F5C800]/30"
        style={{ width: size * 0.42, height: size * 0.42 }}
      />
    </div>
  )
}
