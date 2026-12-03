import { useState, type CSSProperties } from 'react'
import { catalogueImage, commonName, type SpeciesProfile, type FishLanguage } from './catalogue'

function Range({ pair, unit, gap }: { pair: [number, number] | null; unit: string; gap: string | null }) {
  return pair ? (
    <span>
      {pair[0] === pair[1] ? pair[0] : pair.join('–')} {unit}
    </span>
  ) : (
    <span>{gap}</span>
  )
}
export default function CompendiumProfile({
  profile: p,
  lang,
  artworkBase = import.meta.env.BASE_URL,
}: {
  profile: SpeciesProfile
  lang: FishLanguage
  artworkBase?: string
}) {
  const [broken, setBroken] = useState(false)
  const desktop = catalogueImage(p.artwork.desktop.path, artworkBase)
  const mobile = p.artwork.mobile && catalogueImage(p.artwork.mobile.path, artworkBase)
  const size = p.facts.sizeWeight
  const credits = new Set(
    [p.artwork.desktop, p.artwork.mobile, ...p.preferredBaits.map((b) => b.illustration)]
      .filter((image) => image !== null)
      .map((image) => image.credit + ' ' + image.rights)
  )
  const band = p.artwork.subjectBand
  const focusY = p.artwork.focus[1]
  const style = {
    '--art-desktop': desktop ? `url("${desktop}")` : 'none',
    '--art-mobile': mobile ? `url("${mobile}")` : undefined,
    '--art-ratio': p.artwork.desktop.height / p.artwork.desktop.width,
    '--mobile-ratio': p.artwork.mobile ? p.artwork.mobile.height / p.artwork.mobile.width : undefined,
    '--art-focus': focusY,
    ...(band && {
      '--subject-span': Math.max(0.33, 2 * Math.max(focusY - band[0], band[1] - focusY)),
      '--subject-top': band[0] * 100 + '%',
      '--subject-bottom': band[1] * 100 + '%',
    }),
    '--art-x': p.artwork.focus[0] * 100 + '%',
  } as CSSProperties
  return (
    <article className="fc-profile" data-framed={band ? true : undefined} style={style} aria-label={commonName(p, lang)}>
      <div className="fc-habitat">
        {desktop && !broken && (
          <picture>
            {mobile && <source media="(max-width: 767px)" srcSet={mobile} />}
            <img src={desktop} alt={p.artwork.desktop.alt} onError={() => setBroken(true)} />
          </picture>
        )}
      </div>
      <div className="fc-reading">
        <div className="fc-byline">
          <h1>{commonName(p, lang)}</h1>
          <i>{p.scientific_name}</i>
        </div>
        {broken && <p role="status">The habitat illustration could not be loaded.</p>}
        <section aria-label="Key Facts">
          <h2>Key Facts</h2>
          <div className="fc-facts">
            <section>
              <h3>Size &amp; Weight</h3>
              <div className="fc-size">
                <Range pair={size.lengthCm} gap={size.lengthGap} unit="cm" />
                <Range pair={size.weightKg} gap={size.weightGap} unit="kg" />
              </div>
              {size.exceptional && <p className="fc-range-note">{size.exceptional}</p>}
            </section>
            {(['family', 'diet', 'habitat'] as const).map((k) => (
              <section key={k}>
                <h3>{k[0].toUpperCase() + k.slice(1)}</h3>
                <p>{p.facts[k].text ?? p.facts[k].gap}</p>
              </section>
            ))}
          </div>
        </section>
        <div className="fc-chapters">
          <section>
            <h2>Description</h2>
            <p>{p.description}</p>
          </section>
          <section>
            <h2>Distribution &amp; Habitat</h2>
            <p>{p.distributionHabitat}</p>
          </section>
        </div>
        {p.preferredBaits.length > 0 && (
          <section className="fc-baits">
            <h2>Preferred Baits</h2>
            <ul>
              {p.preferredBaits.map((b, i) => (
                <li key={i}>
                  <img
                    src={catalogueImage(b.illustration.path, artworkBase)}
                    alt={b.illustration.alt}
                    loading="lazy"
                  />
                  <div>
                    <h3>{b.category}</h3>
                    <p>{b.description}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <details className="fc-sources">
          <summary>Sources &amp; illustration credits</summary>
          <ul>
            {p.sources.map((s, i) => (
              <li key={i}>
                {/^https?:\/\//i.test(s.url) ? (
                  <a href={s.url} target="_blank" rel="noreferrer">
                    {s.title}
                  </a>
                ) : (
                  s.title
                )}
                {' · '}
                <time dateTime={s.accessedOn}>{s.accessedOn}</time>
              </li>
            ))}
          </ul>
          {p.readiness === 'approved' && <p>Approved for publication · not separately fact-checked</p>}
          {p.readiness === 'verified' && p.factsReviewedOn && (
            <p>
              Fact-checked <time dateTime={p.factsReviewedOn}>{p.factsReviewedOn}</time>
            </p>
          )}
          {p.artReviewedOn && (
            <p>
              Artwork visually reviewed <time dateTime={p.artReviewedOn}>{p.artReviewedOn}</time>
            </p>
          )}
          {[...credits].map((credit) => (
            <p key={credit}>{credit}</p>
          ))}
        </details>
      </div>
    </article>
  )
}
