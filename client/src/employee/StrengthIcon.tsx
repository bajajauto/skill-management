import strengths from '../assets/strengths.png'

/** The strengths artwork, painted in the colour of the surrounding text (the image only supplies the shape). */
export function StrengthIcon({ size = 16 }: { size?: number }) {
  const mask = `url(${strengths}) center / contain no-repeat`
  return <span aria-hidden="true" style={{ display: 'inline-block', width: size, height: size, flex: 'none', background: 'currentColor', mask, WebkitMask: mask, filter: 'drop-shadow(0.6px 0 0 currentColor) drop-shadow(-0.6px 0 0 currentColor) drop-shadow(0 0.6px 0 currentColor) drop-shadow(0 -0.6px 0 currentColor)' }} />
}
