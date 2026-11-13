/** Le modèle et son banc d'essai. */
import { fr } from '@/lib/format.ts'
import { BENCH_TABLE } from '../data.ts'
import { Section } from '../Section.tsx'
import { BenchChart } from '../widgets/BenchChart.tsx'

export function Modele() {
  return (
    <Section id="modele" kicker="ollama/eval" title="Le modèle, choisi sur un banc d’essai" lead="Les mêmes 17 questions en français pour chaque modèle, notées à la main de 0 à 3 : reconnaissance, web, revue de code, logs, élévation de privilèges sous Linux, Windows, crypto, CTF, Active Directory, Python, pièges à hallucination, concision et conversation à plusieurs tours.">
      <div className="revele">
        <BenchChart />
      </div>
      <div className="modele-grille">
        <div className="carte tableau-zone revele">
          <table className="tableau">
            <caption>Le détail, modèle par modèle</caption>
            <thead>
              <tr>
                {['Modèle', 'Note s42', 'Note s7', 'Halluc. /17', 'Tokens/s', 'Sur GPU', 'Mots moy.'].map((h) => (
                  <th key={h} scope="col" className={h === 'Modèle' ? undefined : 'droite'}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {BENCH_TABLE.map((row, i) => (
                <tr key={row[0]} className={i === 0 ? 'ligne-active' : undefined}>
                  {row.map((cell, j) => (
                    <td key={j} className={j === 0 ? undefined : 'droite num'}>
                      {fr(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="carte carte-pad fiche revele">
          <h3>Ce qui tourne sous Prométhée</h3>
          <dl>
            <div>
              <dt>Base</dt>
              <dd>RedSage-Qwen3-8B-DPO (RISys-Lab, ICLR 2026)</dd>
            </div>
            <div>
              <dt>Fichier</dt>
              <dd>GGUF quantifié en Q4_K_M</dd>
            </div>
            <div>
              <dt>Contexte</dt>
              <dd>{fr('8 192 tokens, cache KV en q8_0 : environ 72 Ko par token, 600 Mo au total')}</dd>
            </div>
            <div>
              <dt>Réglages</dt>
              <dd>{fr('température 0,5 · top_p 0,9 · 2 048 tokens max par réponse')}</dd>
            </div>
            <div>
              <dt>Carte</dt>
              <dd>{fr('100 % sur le GPU d’une RTX 5060 Laptop')}</dd>
            </div>
          </dl>
          <p className="citation">
            <span>Extrait du prompt système</span>
            {fr('« Si tu n’es pas sûr d’une information (numéro de CVE, version, option de commande), dis-le clairement au lieu d’inventer. »')}
          </p>
        </div>
      </div>
      <div className="faits-modele">
        <p className="carte carte-pad revele">
          <strong>Même RedSage invente.</strong> {fr('Il a reçu le drapeau « hallucination » sur 10 des 17 questions avec la seed 42, et sur 9 avec la seed 7.')}
        </p>
        <p className="carte carte-pad revele">
          <strong>Aucun modèle testé ne décode correctement le Base64 du CTF.</strong> Ils inventent le flag ou ne le donnent pas.
        </p>
      </div>
    </Section>
  )
}
