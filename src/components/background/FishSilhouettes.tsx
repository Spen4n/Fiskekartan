import './FishSilhouettes.css'

export interface FishSilhouettesProps {
  reducedMotion: boolean
  /** Pauses the drift animation (scene hidden) without implying a reduced-motion preference. */
  paused?: boolean
}

// placeholder artwork — replace with final illustration
const PIKE_PATH =
  'M2 46 L22 40 Q60 34 120 38 L250 36 Q330 34 392 40 L408 22 L400 44 L412 66 L394 50 ' +
  'Q330 56 290 56 L272 70 L262 56 L250 56 L236 40 L230 40 Q150 54 80 56 Q40 56 2 46 Z'

// placeholder artwork — replace with final illustration
const PERCH_PATH =
  'M4 70 Q30 40 80 34 L96 14 L104 30 L120 12 L132 30 L142 28 L152 16 L168 30 L190 30 ' +
  'Q230 40 250 62 L280 44 L276 66 L284 90 L250 74 Q220 100 170 104 L150 118 L146 104 ' +
  'Q60 104 4 70 Z'

interface FishProps {
  kind: 'pike' | 'perch'
  className: string
  viewBox: string
  path: string
  reducedMotion: boolean
  paused: boolean
}

function Fish({ kind, className, viewBox, path, reducedMotion, paused }: FishProps) {
  const classes = ['fish-silhouette', className, reducedMotion || paused ? 'fish-silhouette--paused' : '']
    .filter(Boolean)
    .join(' ')
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      data-fish={kind}
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className={classes}
      viewBox={viewBox}
      style={{ pointerEvents: 'none' }}
    >
      <path d={path} />
    </svg>
  )
}

function FishSilhouettes({ reducedMotion, paused = false }: FishSilhouettesProps) {
  return (
    <div
      aria-hidden="true"
      data-testid="fish-silhouettes"
      style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
    >
      <Fish
        kind="pike"
        className="fish-silhouette--pike"
        viewBox="0 0 414 80"
        path={PIKE_PATH}
        reducedMotion={reducedMotion}
        paused={paused}
      />
      <Fish
        kind="perch"
        className="fish-silhouette--perch"
        viewBox="0 0 290 120"
        path={PERCH_PATH}
        reducedMotion={reducedMotion}
        paused={paused}
      />
      <Fish
        kind="perch"
        className="fish-silhouette--small"
        viewBox="0 0 290 120"
        path={PERCH_PATH}
        reducedMotion={reducedMotion}
        paused={paused}
      />
    </div>
  )
}

export default FishSilhouettes