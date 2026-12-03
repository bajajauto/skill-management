import development from '../assets/development-areas.png'

/** The development-areas artwork, shown in its own colours. */
export function DevelopmentIcon({ size = 16 }: { size?: number }) {
  return <img src={development} alt="" width={size} height={size} style={{ flex: 'none' }} />
}
