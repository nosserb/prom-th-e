/** Les erreurs vues pendant les tests, et les contrôles qui les rattrapent. */
import { glow } from '@/components/ui.tsx'
import { cx, fr } from '@/lib/format.ts'
import { CONTROLS } from '../data.ts'
import { Section } from '../Section.tsx'

export function Controles() {
  return (
    <Section id="controles" band kicker="Contrôle automatique" title="Les erreurs vues pendant les tests, et ce qui les rattrape" lead="Chaque contrôle ci-dessous part d’une erreur réelle du modèle dans la TUI. Quand elle a été mesurée, tu as le chiffre avant et après.">
      <div className="controles">
        {CONTROLS.map((c) => (
          <article key={c.title} className={cx('carte carte-survol lueur controle revele', c.wide && 'large')} onPointerMove={glow}>
            <span className="controle-vu">{c.seen}</span>
            <h3>{fr(c.title)}</h3>
            <p>{fr(c.text)}</p>
            {c.sample ? <p className="controle-exemple">{fr(c.sample)}</p> : null}
            {c.before || c.after ? (
              <div className={cx('mesure', !(c.before && c.after) && 'seule')}>
                {c.before ? (
                  <div className="avant">
                    <span>{c.before[0]}</span>
                    <strong>{c.before[1]}</strong>
                  </div>
                ) : null}
                {c.after ? (
                  <div className="apres">
                    <span>{c.after[0]}</span>
                    <strong>{c.after[1]}</strong>
                  </div>
                ) : null}
              </div>
            ) : null}
            {c.tag ? <span className="controle-tag">{c.tag}</span> : null}
          </article>
        ))}
      </div>
    </Section>
  )
}
