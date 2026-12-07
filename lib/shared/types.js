/**
 * Contrats partagés entre le serveur local et l'interface.
 * Des types, et une seule constante (SEVERITIES).
 */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
/**
 * Réglages qui se changent sur le PC seulement : depuis le téléphone, la politique ne peut pas être élargie. Le serveur
 * refuse (403, pc_only) tout changement de ces champs venu du téléphone, l'interface les y montre désactivés.
 */
export const PC_ONLY_SETTINGS = ['engine.roots', 'engine.constrainedLanguage', 'engine.confirmRead', 'allowlist.custom', 'allowlist.unlocked', 'policy', 'ollama.baseUrl', 'search.url', 'fullCyber', 'autoRun'];
