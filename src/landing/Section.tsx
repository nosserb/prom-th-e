/** Section de la présentation : surtitre, titre, chapeau, puis le contenu. */
import type { ReactNode } from 'react'
import { cx, fr } from '@/lib/format.ts'

export function Section({ id, kicker, title, lead, children, band }: { id: string; kicker: string; title: string; lead?: string; children: ReactNode; band?: boolean }) {
  return (
    <section id={id} className={cx('section', band && 'bande')}>
      <div className="colonne">
        <div className="section-tete revele">
          <p className="surtitre">{kicker}</p>
          <h2>{title}</h2>
          {lead ? <p>{fr(lead)}</p> : null}
        </div>
        {children}
      </div>
    </section>
  )
}
