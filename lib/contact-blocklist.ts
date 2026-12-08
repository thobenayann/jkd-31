/**
 * Liste noire du formulaire de contact : expéditeurs dont les messages sont
 * jetés sans aucun envoi, pas même en quarantaine. Fonctions pures.
 *
 * Réservée aux sources de phishing avérées et répétées. Un message seulement
 * douteux part en quarantaine (`lib/contact-screening.ts`), où quelqu'un le lit
 * et peut le transférer. Ici, personne ne le lit : une entrée ne doit pas pouvoir
 * toucher un vrai visiteur du club.
 */

/**
 * Domaines d'adresse bannis, sous-domaines compris, en minuscules.
 *
 * `my.id` : domaines personnels gratuits indonésiens. Cinq vagues de phishing
 * du 10 novembre au 8 décembre 2026, même texte à chaque fois, toutes depuis
 * `probox.my.id` ou `lemail.my.id`. Voir
 * `docs/reviews/2026-12-07-quarantaine-formulaire-contact.md`.
 */
export const BLOCKED_EMAIL_DOMAINS: readonly string[] = Object.freeze(['my.id']);

export type BlockedLog = {
    event: 'contact_screening';
    verdict: 'blocked';
    reasons: ['email_domain_blocked'];
    /** L'entrée de la liste appliquée, jamais l'adresse saisie. */
    blockedDomain: string;
};

/**
 * Entrée de la liste qui bannit cette adresse, ou `null`. Seul le domaine, après
 * le dernier `@`, est lu : `my.id@exemple.fr` passe. Une entrée bannit le domaine
 * lui-même et ses sous-domaines, jamais un domaine qui finit par les mêmes lettres
 * (`enemy.id`) ni un domaine qui la contient ailleurs (`my.id.fr`).
 */
export function findBlockedEmailDomain(
    email: string,
    blocked: readonly string[] = BLOCKED_EMAIL_DOMAINS
): string | null {
    const at = email.lastIndexOf('@');
    if (at < 0) return null;

    const domain = email
        .slice(at + 1)
        .trim()
        .toLowerCase()
        .replace(/\.$/, '');

    return blocked.find((entry) => domain === entry || domain.endsWith(`.${entry}`)) ?? null;
}

/** Ligne de trace d'un message banni, au format des lignes `contact_screening`. */
export function toBlockedLog(blockedDomain: string): BlockedLog {
    return {
        event: 'contact_screening',
        verdict: 'blocked',
        reasons: ['email_domain_blocked'],
        blockedDomain,
    };
}
