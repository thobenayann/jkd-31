/**
 * Enveloppe du mail envoyé pour un message du formulaire : objet, destinataire
 * de la réponse, envoi ou non de la confirmation au visiteur, et adresse
 * d'arrivée (bureau ou quarantaine), selon le tri des liens
 * (`contact-screening.ts`). Fonctions pures.
 *
 * Inspiré de `src/lib/contact-email-content.mjs` d'Hexoprint.
 */

import { SITE_DOMAIN } from '@/constant/site';
import type { ScreeningReason, ScreeningResult } from './contact-screening';

export const ADMIN_SUBJECT = `Nouveau message provenant du site ${SITE_DOMAIN}`;
export const SUSPECT_SUBJECT_PREFIX = '[À VÉRIFIER] ';
/**
 * Le texte après le préfixe diffère de `ADMIN_SUBJECT` : Gmail regroupe les
 * mails d'un même expéditeur au même objet en ignorant ce qui est entre
 * crochets. Avec le même texte, un message signalé rejoignait la conversation
 * des messages propres, et la liste l'affichait sans `[À VÉRIFIER]`.
 */
export const SUSPECT_SUBJECT = `${SUSPECT_SUBJECT_PREFIX}Message signalé sur le site ${SITE_DOMAIN}`;
export const SUSPECT_BANNER_TITLE = 'Message à vérifier avant toute action';
export const SUSPECT_BANNER_BODY =
    "Ce message a été mis en quarantaine automatiquement. Il n'a pas été transmis au bureau. Ses liens ont été désactivés. N'en recopiez aucun dans un navigateur tant que vous n'avez pas vérifié l'expéditeur. S'il s'agit d'une vraie demande, transférez-le au bureau ou répondez en copiant l'adresse e-mail ci-dessous.";

/** Motifs du tri, formulés pour suivre « Signalé car ». */
export const REASON_LABELS: Readonly<Record<ScreeningReason, string>> = Object.freeze({
    link_not_allowed: 'il contient un lien vers un site extérieur au club',
    link_in_identity_field: 'un lien figure dans le nom ou le téléphone',
});

export type AdminEnvelope = {
    subject: string;
    /**
     * Absent si le message est suspect : répondre au mail écrirait à
     * l'expéditeur du message piégé.
     */
    replyTo: string | undefined;
    /** Faux si le message est suspect : le site ne relaie rien vers l'adresse saisie. */
    sendConfirmation: boolean;
};

/**
 * Seul un message `clean` suit le parcours normal. Tout le reste, y compris un
 * verdict absent ou inattendu, est traité comme suspect : en cas de doute, on
 * n'envoie rien au visiteur.
 */
export function isCleanScreening(screening: Pick<ScreeningResult, 'verdict'> | undefined): boolean {
    return screening?.verdict === 'clean';
}

export function buildAdminEnvelope(
    screening: Pick<ScreeningResult, 'verdict'> | undefined,
    senderEmail: string
): AdminEnvelope {
    const clean = isCleanScreening(screening);
    return {
        subject: clean ? ADMIN_SUBJECT : SUSPECT_SUBJECT,
        replyTo: clean ? senderEmail : undefined,
        sendConfirmation: clean,
    };
}

/** Adresses fournies par la configuration de l'environnement (`email-config.ts`). */
export type AdminRecipients = {
    /** Le bureau. */
    to: string;
    /** Copie des messages propres. */
    cc?: string;
    /** Seule adresse qui reçoit les messages suspects. */
    quarantine?: string;
};

/** Destinataires du mail, ou `null` si le message est retenu sans envoi. */
export type AdminRoute = { to: string; cc: string | undefined } | null;

/**
 * Un message propre part au bureau, avec la copie. Un message suspect ne part
 * qu'à la quarantaine, jamais au bureau ni en copie : depuis la campagne de
 * novembre 2026, le signalement seul ne suffisait plus, les messages arrivaient
 * quand même dans la boîte du bureau.
 *
 * Sans adresse de quarantaine, le message suspect est retenu (`null`). En cas
 * d'oubli de configuration, mieux vaut perdre un message douteux que de le
 * livrer au bureau.
 */
export function routeAdminEmail(
    screening: Pick<ScreeningResult, 'verdict'> | undefined,
    recipients: AdminRecipients
): AdminRoute {
    if (isCleanScreening(screening)) {
        return { to: recipients.to, cc: recipients.cc || undefined };
    }
    const quarantine = recipients.quarantine?.trim();
    return quarantine ? { to: quarantine, cc: undefined } : null;
}

/** Libellés des motifs connus, dans l'ordre du tri. Un motif inconnu est ignoré. */
export function reasonLabels(reasons: readonly string[] | undefined): string[] {
    return (reasons ?? [])
        .filter((reason): reason is ScreeningReason => Object.hasOwn(REASON_LABELS, reason))
        .map((reason) => REASON_LABELS[reason]);
}
