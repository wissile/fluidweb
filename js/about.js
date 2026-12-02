// About page: the portrait made of four tiles, and the story chapters with a progress rail.
;(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
  const play = () => window.FWPlay

  // ---- Portrait: tilts toward the cursor, comes apart and snaps back when tapped ----
  const portrait = document.querySelector('[data-portrait]')
  if (portrait) {
    const tiles = portrait.querySelector('.portrait-tiles')
    let frame = 0
    if (!reduceMotion.matches) {
      // One assembly on arrival: the tiles start a little apart and snap together.
      portrait.classList.add('assemble')
      setTimeout(() => portrait.classList.remove('assemble'), 1200)
    }
    portrait.addEventListener('pointermove', (event) => {
      if (!finePointer.matches || reduceMotion.matches) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const box = tiles.getBoundingClientRect()
        const x = (event.clientX - box.left) / box.width - 0.5
        const y = (event.clientY - box.top) / box.height - 0.5
        portrait.style.setProperty('--rx', `${(-y * 10).toFixed(2)}deg`)
        portrait.style.setProperty('--ry', `${(x * 12).toFixed(2)}deg`)
        portrait.style.setProperty('--spread', `${(Math.hypot(x, y) * 14).toFixed(1)}px`)
        portrait.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(1)}%`)
        portrait.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(1)}%`)
      })
    })
    portrait.addEventListener('pointerleave', () => {
      for (const name of ['--rx', '--ry', '--spread']) portrait.style.removeProperty(name)
    })
    let busy = false
    portrait.addEventListener('click', (event) => {
      if (busy) return
      busy = true
      portrait.classList.add('burst')
      const fx = play()
      if (fx) {
        // Four notes, one per tile, then they snap back together.
        ;[0, 2, 4, 7].forEach((step, i) => fx.pluck(fx.stepFreq('website', step + 5), { at: i * 0.07, level: 0.22, length: 0.6, x: event.clientX }))
        fx.burst(event.clientX, event.clientY, 250, 20)
      }
      if (window.FWExperience) window.FWExperience.haptic([10, 40, 10])
      setTimeout(() => portrait.classList.remove('burst'), 520)
      setTimeout(() => (busy = false), 900)
    })
  }

  // ---- Chapters: the rail fills and each chapter lights up as it reaches the middle of the screen ----
  const chapters = document.querySelector('[data-chapters]')
  if (chapters) {
    const items = Array.from(chapters.querySelectorAll('.chapter'))
    const fill = chapters.querySelector('.chapter-fill')
    let ticking = false
    const update = () => {
      ticking = false
      const line = window.innerHeight * 0.55
      const box = chapters.getBoundingClientRect()
      const progress = Math.max(0, Math.min(1, (line - box.top) / box.height))
      fill.style.transform = `scaleY(${progress.toFixed(3)})`
      for (const item of items) item.classList.toggle('lit', item.getBoundingClientRect().top < line)
    }
    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          ticking = true
          requestAnimationFrame(update)
        }
      },
      { passive: true },
    )
    window.addEventListener('resize', update)
    update()
  }
})()
