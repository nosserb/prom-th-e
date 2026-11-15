/**
 * Réglages, partie Téléphone : ouvrir la console au téléphone, l'appairer, retirer un appareil. Feuille : telephone.css.
 *
 * Sur le PC seulement (GET, PUT /api/telephone, POST /api/telephone/code, DELETE /api/telephone/appareils/:id). Ouvert, le serveur
 * répond aussi sur le réseau local, en HTTPS, aux appareils appairés. Un code d'appairage sert une fois, 10 minutes : le QR code
 * porte l'adresse et le code (#appairer=CODE, lu par services/api.ts sur le téléphone), le code se tape aussi à la main.
 * Le certificat est fabriqué par le PC : le téléphone affiche un avertissement à la première visite, la page donne le début de
 * l'empreinte à comparer.
 *
 * Ouvrir passe par une confirmation qui dit ce que ça ouvre (DEC 6), fermer se fait tout de suite. L'état affiché est celui que
 * le serveur a rendu (MVT 5), relu toutes les 3 s tant que l'accès est ouvert : un appareil qui vient de s'appairer apparaît, le
 * code consommé disparaît.
 *
 * Sur le téléphone, la partie dit seulement quel appareil est connecté : l'accès se gère sur le PC.
 */
import { RefreshCw, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { PhoneDevice, PhoneState } from '@shared/types.ts'
import { Button } from '@/components/Button.tsx'
import { Switch } from '@/components/Field.tsx'
import { ErrorBlock, Loading, Message } from '@/components/Message.tsx'
import { ConfirmDialog } from '@/components/Overlay.tsx'
import { DataList, Fact } from '@/components/Register.tsx'
import { ago, fr } from '@/lib/format.ts'
import { frProse } from '@/lib/litteraux.ts'
import { api, errorMessage } from '@/services/api.ts'
import { useConnection, useStatus, useToast, type ToastTone } from '@/services/stores.tsx'
import '@/styles/console/telephone.css'

/** Relecture de l'état tant que l'accès est ouvert. */
export const RELECTURE_MS = 3000
/** La marge claire autour du QR code, en modules : la norme en demande 4 pour qu'un appareil photo le lise. */
const MARGE = 4

/** « ABCDEFGH » devient « ABCD-EFGH », plus facile à recopier. */
export const codeLisible = (code: string): string => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code)

/**
 * Les modules foncés, ligne par ligne, regroupés en traits horizontaux : un seul chemin, net à toute taille. Chaque trait se
 * lit « M x y h longueur v1 h -longueur z », décalé de la marge.
 */
export function cheminDuQr(lignes: readonly string[], marge = MARGE): string {
  let d = ''
  lignes.forEach((ligne, y) => {
    let x = 0
    while (x < ligne.length) {
      if (ligne[x] !== '1') {
        x++
        continue
      }
      let fin = x
      while (fin < ligne.length && ligne[fin] === '1') fin++
      d += `M${x + marge} ${y + marge}h${fin - x}v1h-${fin - x}z`
      x = fin
    }
  })
  return d
}

/** Le QR code d'appairage : modules foncés sur fond clair, marge comprise, sans lissage (crispEdges). */
export function QrCode({ lignes, label }: { lignes: readonly string[]; label: string }) {
  const cote = (lignes[0]?.length ?? 0) + MARGE * 2
  return (
    <svg className="telephone-qr" viewBox={`0 0 ${cote} ${cote}`} role="img" aria-label={label} shapeRendering="crispEdges" data-modules={lignes[0]?.length ?? 0}>
      <rect className="telephone-qr-fond" width={cote} height={cote} />
      <path className="telephone-qr-modules" d={cheminDuQr(lignes)} />
    </svg>
  )
}

const heure = (iso: string): string => new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
const jour = (iso: string): string => new Date(iso).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
/** Les quatre premiers octets de l'empreinte, « AB:CD:EF:01 » : assez pour comparer d'un coup d'œil. */
const debutDeLEmpreinte = (empreinte: string): string => empreinte.split(':').slice(0, 4).join(':')

const PHRASE = fr(
  'Ouvert, l’accès rend la console joignable depuis ton réseau local, en HTTPS, par les téléphones que tu appaires avec un code. Avec Tailscale installé sur ce PC et sur le téléphone, elle l’est aussi de l’extérieur, sans rien ouvrir sur internet. La liste blanche, les dossiers autorisés et les protections du moteur ne se changent que sur ce PC.',
)

type Occupation = 'ouverture' | 'fermeture' | 'code' | 'retrait' | null

/** La partie Téléphone, sur le PC. */
export function TelephoneDuPc() {
  const toast = useToast()
  const { report } = useConnection()
  const { refresh } = useStatus()
  const [etat, setEtat] = useState<PhoneState | null>(null)
  const [erreur, setErreur] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  const [maintenant, setMaintenant] = useState(() => Date.now())
  const [aOuvrir, setAOuvrir] = useState(false)
  const [aRetirer, setARetirer] = useState<PhoneDevice | null>(null)
  const [occupe, setOccupe] = useState<Occupation>(null)
  // Seule la dernière requête partie écrit l'état : une relecture lente n'efface pas la réponse d'une action plus récente.
  const sequence = useRef(0)

  useEffect(() => {
    const n = ++sequence.current
    const controller = new AbortController()
    api<PhoneState>('GET', '/api/telephone', undefined, controller.signal)
      .then((e) => {
        if (n !== sequence.current) return
        setEtat(e)
        setErreur(null)
        setMaintenant(Date.now())
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        report(err)
        if (n === sequence.current) setErreur(errorMessage(err))
      })
    return () => controller.abort()
  }, [tick, report])

  const ouvert = etat?.active === true
  useEffect(() => {
    if (!ouvert) return
    const minuterie = window.setInterval(() => setTick((n) => n + 1), RELECTURE_MS)
    return () => window.clearInterval(minuterie)
  }, [ouvert])

  const agir = async (quoi: Exclude<Occupation, null>, requete: () => Promise<PhoneState>, reussite: [ToastTone, string] | null, refus: string): Promise<void> => {
    const n = ++sequence.current
    setOccupe(quoi)
    try {
      const e = await requete()
      if (n === sequence.current) {
        setEtat(e)
        setErreur(null)
        setMaintenant(Date.now())
      }
      if (reussite) toast(reussite[0], reussite[1])
      refresh()
    } catch (err) {
      report(err)
      toast('erreur', refus, errorMessage(err))
    } finally {
      setOccupe(null)
    }
  }
  const ouvrir = (): void => {
    setAOuvrir(false)
    // Ouvrir élargit ce qui peut joindre la console : le ton neutre, comme les autres relâchements (C-arbitrage-P6 §3).
    void agir('ouverture', () => api<PhoneState>('PUT', '/api/telephone', { active: true }), ['info', 'Accès téléphone ouvert'], 'Ouverture refusée')
  }
  const fermer = (): void => void agir('fermeture', () => api<PhoneState>('PUT', '/api/telephone', { active: false }), ['ok', 'Accès téléphone fermé'], 'Fermeture refusée')
  const nouveauCode = (): void => void agir('code', () => api<PhoneState>('POST', '/api/telephone/code'), null, 'Nouveau code refusé')
  const retirer = (appareil: PhoneDevice): void => {
    setARetirer(null)
    void agir('retrait', () => api<PhoneState>('DELETE', `/api/telephone/appareils/${encodeURIComponent(appareil.id)}`), ['ok', 'Téléphone retiré'], 'Retrait refusé')
  }

  if (!etat) return erreur ? <ErrorBlock message={erreur} onRetry={() => setTick((n) => n + 1)} /> : <Loading label="Lecture de l’accès téléphone" />

  const pairing = etat.pairing
  const expire = pairing !== null && Date.parse(pairing.expiresAt) <= maintenant
  return (
    <>
      <p className="phrase-note">{PHRASE}</p>
      <Switch
        label="Accès depuis le téléphone"
        description="Sur ton réseau local et par Tailscale, en HTTPS, pour les appareils appairés."
        checked={etat.active}
        disabled={occupe === 'ouverture' || occupe === 'fermeture'}
        onChange={(v) => (v ? setAOuvrir(true) : fermer())}
      />
      {etat.error ? (
        <Message issue="echec" word="Injoignable">
          {frProse(etat.error)}
        </Message>
      ) : null}

      {etat.active && !etat.error ? (
        <div className="telephone-appairage">
          {pairing && !expire ? <QrCode lignes={pairing.qr} label="QR code d’appairage : il ouvre la console sur le téléphone et l’appaire" /> : null}
          <div className="telephone-faits">
            <DataList layout="pile">
              <Fact label={etat.urls.length > 1 ? 'Adresses' : 'Adresse'} literal>
                {etat.urls.map((u) => (
                  <span key={u} className="telephone-adresse">
                    {u}
                  </span>
                ))}
              </Fact>
              <Fact label="Code d’appairage">
                {!pairing ? (
                  'Aucun en cours'
                ) : expire ? (
                  'Expiré'
                ) : (
                  <>
                    <span className="t-donnee telephone-code">{codeLisible(pairing.code)}</span>
                    <span className="telephone-echeance">{fr(`Valable une fois, jusqu’à ${heure(pairing.expiresAt)}`)}</span>
                  </>
                )}
              </Fact>
              {etat.fingerprint ? (
                <Fact label="Empreinte du certificat" literal>
                  <span className="telephone-empreinte">{etat.fingerprint}</span>
                </Fact>
              ) : null}
            </DataList>
            <Button icon={<RefreshCw aria-hidden="true" />} busy={occupe === 'code'} onClick={nouveauCode}>
              Nouveau code
            </Button>
            {etat.fingerprint ? (
              <p className="phrase-note">
                {fr(
                  `À la première visite, le navigateur du téléphone affiche un avertissement : le certificat a été fabriqué par ce PC, aucune autorité ne l’a signé. Dans le détail du certificat, vérifie que l’empreinte SHA-256 commence par ${debutDeLEmpreinte(etat.fingerprint)}, puis continue vers le site.`,
                )}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}

      {etat.devices.length > 0 ? (
        <div className="telephone-appareils">
          <h3 className="t-interface telephone-appareils-titre">Appareils appairés</h3>
          <ul className="telephone-liste">
            {etat.devices.map((d) => (
              <li key={d.id} className="telephone-appareil">
                <span className="telephone-appareil-texte">
                  <span className="telephone-appareil-nom">{d.name}</span>
                  <span className="telephone-appareil-dates">
                    Appairé le {jour(d.pairedAt)}, {d.lastSeenAt ? `vu ${ago(d.lastSeenAt)}` : 'pas encore revenu'}
                  </span>
                </span>
                <Button variant="nu" size="s" icon={<Trash2 aria-hidden="true" />} aria-label={`Retirer ${d.name}, appairé le ${jour(d.pairedAt)}`} disabled={occupe === 'retrait'} onClick={() => setARetirer(d)}>
                  Retirer
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {aOuvrir ? (
        <ConfirmDialog title="Ouvrir la console au téléphone ?" tone="contour" confirmLabel="Ouvrir" onCancel={() => setAOuvrir(false)} onConfirm={ouvrir}>
          <p>La console devient joignable depuis ton réseau local, et par Tailscale s’il est installé, en HTTPS, par les appareils que tu appaires avec un code. Un appareil qui n’est pas appairé voit la page d’appairage et rien d’autre.</p>
          <p>{fr('Le certificat est fabriqué par ce PC : à la première visite, le navigateur du téléphone affiche un avertissement. Depuis le téléphone, la liste blanche, les dossiers autorisés et les protections du moteur ne se changent pas.')}</p>
        </ConfirmDialog>
      ) : null}

      {aRetirer ? (
        <ConfirmDialog title="Retirer ce téléphone ?" tone="contour" confirmLabel="Retirer" confirmIcon={<Trash2 aria-hidden="true" />} onCancel={() => setARetirer(null)} onConfirm={() => retirer(aRetirer)}>
          <p className="reglages-objet">{aRetirer.name}</p>
          <p>Il ne pourra plus ouvrir la console. Pour revenir, il lui faudra un nouveau code.</p>
        </ConfirmDialog>
      ) : null}
    </>
  )
}

/** La partie Téléphone, sur le téléphone : quel appareil est connecté, et où se gère l'accès. */
export function TelephoneDistant({ appareil }: { appareil: string | null }) {
  return (
    <>
      <DataList>
        <Fact label="Cet appareil">{appareil ?? 'Ce téléphone'}</Fact>
      </DataList>
      <p className="phrase-note">{fr('L’accès depuis le téléphone se gère sur le PC, dans Réglages, Téléphone : c’est là que tu le fermes ou que tu retires un appareil.')}</p>
    </>
  )
}
