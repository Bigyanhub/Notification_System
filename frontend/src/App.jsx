import { useState } from 'react'

export default function App() {
  const [copied, setCopied] = useState(false)

  const handleAction = () => {
    setCopied(true)
    setTimeout(() => setCopied(false), 2400)
  }

  return (
    <main className="relative min-h-screen w-full flex items-center justify-center px-4 overflow-hidden bg-[#080b11]">
      {/* Ambient background glow effects */}
      <div 
        aria-hidden="true" 
        className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[520px] h-[520px] bg-gradient-to-tr from-indigo-600/20 via-purple-500/15 to-pink-500/10 rounded-full blur-[130px] opacity-70 animate-pulse" 
        style={{ animationDuration: '7s' }}
      />
      <div 
        aria-hidden="true" 
        className="pointer-events-none absolute bottom-10 left-1/2 -translate-x-1/2 w-[380px] h-[260px] bg-cyan-500/10 rounded-full blur-[120px]" 
      />

      {/* Subtle modern dot grid backdrop */}
      <div 
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.16] [background-image:radial-gradient(rgba(255,255,255,0.25)_1px,transparent_1px)] [background-size:24px_24px]"
      />

      {/* Center Hero Content */}
      <div className="relative z-10 max-w-2xl mx-auto flex flex-col items-center text-center">
        {/* Status Pill Badge */}
        <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] backdrop-blur-md shadow-inner text-xs font-medium text-slate-300 transition-all hover:bg-white/[0.07] hover:border-white/[0.14] mb-8 cursor-default">
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
          </span>
          <span className="text-slate-400">Environment Ready</span>
          <span className="h-3 w-px bg-white/10" />
          <span className="text-emerald-400/90 font-semibold tracking-wide">Tailwind v4 Active</span>
        </div>

        {/* Main Heading */}
        <h1 className="text-5xl sm:text-6xl md:text-7xl lg:text-8xl font-extrabold tracking-tight text-white mb-6 select-none">
          Let’s{' '}
          <span className="bg-gradient-to-r from-indigo-400 via-purple-300 to-pink-400 bg-clip-text text-transparent">
            Start.
          </span>
        </h1>

        {/* Tagline */}
        <p className="text-base sm:text-lg md:text-xl text-slate-400 max-w-lg mb-10 leading-relaxed font-normal">
          Clean slate, styled with Tailwind CSS. Your notification architecture is ready for crafting.
        </p>

        {/* Interactive CTA */}
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
          <button
            onClick={handleAction}
            className="group relative inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-sm text-white bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 active:scale-[0.98] shadow-lg shadow-indigo-500/25 transition-all duration-200 cursor-pointer w-full sm:w-auto"
          >
            <span>{copied ? '🚀 Ready to Build!' : 'Get Started'}</span>
            <svg
              className={`w-4 h-4 transition-transform duration-200 ${
                copied ? 'translate-x-1' : 'group-hover:translate-x-0.5'
              }`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.5 4.5L21 12m0 0l-7.5 7.5M21 12H3" />
            </svg>
          </button>
        </div>

        {/* Micro Tech Stack Chips */}
        <div className="mt-14 pt-8 border-t border-white/[0.06] flex flex-wrap items-center justify-center gap-2.5 text-xs text-slate-400">
          <div className="px-3 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.06] backdrop-blur-sm">
            ⚡ Vite
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.06] backdrop-blur-sm">
            ⚛️ React 19
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-white/[0.03] border border-white/[0.06] backdrop-blur-sm">
            🎨 Tailwind CSS v4
          </div>
        </div>
      </div>
    </main>
  )
}
