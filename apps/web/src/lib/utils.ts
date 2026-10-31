import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

/** tailwind-merge perlu tahu skala font & radius custom dari @theme, kalau tidak `text-kpi` dianggap warna. */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      'font-size': [{ text: ['ui', 'dense', 'label', 'section', 'title', 'kpi', 'hero', 'speed'] }],
      rounded: [{ rounded: ['sign', 'control', 'float'] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
