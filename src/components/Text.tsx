/** Textes communs aux pages : en-tête de page. Sorti de Shell.tsx, que chaque page importait pour lui seul. */
import type { ReactNode } from 'react'

/** En-tête commun des pages de la console. */
export function PageHead({ kicker, title, children, actions }: { kicker: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-tete">
      <div>
        <p className="surtitre">{kicker}</p>
        <h1>{title}</h1>
        {children ? <p className="t2 page-intro">{children}</p> : null}
      </div>
      {actions ? <div className="rangee page-actions">{actions}</div> : null}
    </div>
  )
}
