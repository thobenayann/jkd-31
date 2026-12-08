'use server';

import { AdminContactEmail } from '@/emails/admin-contact-email';
import { ConfirmationEmail } from '@/emails/confirmation-email';
import {
    buildAdminEnvelope,
    routeAdminEmail,
} from '@/lib/contact-admin-email';
import { findBlockedEmailDomain, toBlockedLog } from '@/lib/contact-blocklist';
import {
    type ScreeningResult,
    screenContactSubmission,
    toScreeningLog,
} from '@/lib/contact-screening';
import { parseContactSubmission } from '@/lib/validation/contact';
import { render } from '@react-email/components';
import { headers } from 'next/headers';
import { checkContactRateLimit } from './contact-rate-limit';
import { emailConfig } from './email-config';
import { sendEmailWithNodemailer } from './email-transport';
import type { ContactFormResult, EmailFormData } from './email.types';

const CONFIRMATION_SUBJECT = 'Confirmation de réception - JKD Self Defense 31';

const logDebug = (message: string, data?: unknown) => {
    if (process.env.NODE_ENV === 'development') {
        console.log(`[Email Debug] ${message}`, data || '');
    }
};

/**
 * Server action du formulaire de contact.
 *
 * Next.js l'expose comme un point d'entrée POST public : le payload est
 * `unknown` tant que `parseContactSubmission` ne l'a pas validé.
 *
 * Ordre : honeypot, validation, liste noire, limitation de débit, tri des
 * liens, envoi. Seules les soumissions qui peuvent partir consomment le quota,
 * car seules elles coûtent des mails. Une adresse de la liste noire
 * (`lib/contact-blocklist.ts`) est jetée sans aucun envoi, avec le même faux
 * succès que le champ piège. Un message suspect part en quarantaine (`QUARANTINE_MAIL`),
 * jamais au bureau : signalé et désamorcé, sans Reply-To ni confirmation. Une
 * vraie demande mal classée y reste lisible et peut être transférée. Le
 * visiteur reçoit la même réponse dans tous les cas.
 */
export const sendEmail = async (
    payload: unknown
): Promise<ContactFormResult> => {
    const submission = parseContactSubmission(payload);

    if (submission.kind === 'spam') {
        // Faux succès : le robot ne doit pas savoir qu'il est repéré.
        logDebug('Honeypot rempli, soumission ignorée');
        return { status: 'success' };
    }

    if (submission.kind === 'invalid') {
        return { status: 'invalid', fieldErrors: submission.fieldErrors };
    }

    const blockedDomain = findBlockedEmailDomain(submission.data.email);
    if (blockedDomain) {
        // Faux succès, comme pour le champ piège : rien ne part, pas même en
        // quarantaine. La trace ne garde que la règle appliquée.
        console.warn(JSON.stringify(toBlockedLog(blockedDomain)));
        return { status: 'success' };
    }

    const rateLimit = await checkContactRateLimit(
        await headers(),
        submission.data.email
    );
    if (rateLimit === 'sender_limited') {
        return { status: 'rate_limited' };
    }

    const screening = screenContactSubmission(submission.data);
    logScreening(screening);

    // Destinataire saturé : le bureau reçoit la demande, la confirmation saute.
    return deliver(
        submission.data,
        screening,
        rateLimit !== 'recipient_limited'
    );
};

/**
 * Une ligne JSON par message valide, sans aucune donnée saisie : verdict,
 * motifs et hôtes des liens. Au niveau `warn` si le message est suspect, pour
 * le repérer d'un filtre dans les logs Vercel.
 */
const logScreening = (screening: ScreeningResult) => {
    const line = JSON.stringify(toScreeningLog(screening));
    if (screening.verdict === 'suspect') {
        console.warn(line);
    } else {
        console.info(line);
    }
};

const deliver = async (
    formData: EmailFormData,
    screening: ScreeningResult,
    recipientAvailable: boolean
): Promise<ContactFormResult> => {
    const environment = emailConfig.getEnvironment();
    const config = emailConfig.getConfig(environment);
    const envelope = buildAdminEnvelope(screening, formData.email);
    const route = routeAdminEmail(screening, config);

    logDebug('Environnement détecté', environment);
    logDebug('Configuration email', {
        to: config.to,
        from: config.from,
        cc: config.cc,
        quarantine: config.quarantine,
    });

    if (!route) {
        // Message suspect sans adresse de quarantaine : il ne part nulle part,
        // surtout pas au bureau. Aucune donnée saisie dans cette ligne.
        console.error(
            '[contact] Message suspect retenu sans envoi : QUARANTINE_MAIL absente.'
        );
        return { status: 'success' };
    }

    try {
        // 1. Mail au bureau (avec CC si configuré), ou à la seule quarantaine
        // si le message est suspect : objet signalé, liens désamorcés, pas de
        // Reply-To.
        const adminResult = await sendEmailWithNodemailer({
            html: await render(AdminContactEmail({ ...formData, screening })),
            subject: envelope.subject,
            from: config.from,
            to: route.to,
            replyTo: envelope.replyTo,
            cc: route.cc,
        });

        if (!adminResult.success) {
            // Le détail SMTP reste dans les logs serveur.
            console.error(
                "[contact] Échec de l'envoi du mail admin :",
                adminResult.error
            );
            return { status: 'error' };
        }

        logDebug('Email admin envoyé avec succès', {
            messageId: adminResult.messageId,
        });

        // Message suspect : rien ne part vers l'adresse saisie.
        if (!envelope.sendConfirmation) {
            return { status: 'success' };
        }

        if (!recipientAvailable) {
            console.warn(
                '[contact] Destinataire saturé : confirmation non envoyée.'
            );
            return { status: 'success' };
        }

        // 2. Confirmation au visiteur, une seule adresse validée
        const confirmationResult = await sendEmailWithNodemailer({
            html: await render(
                ConfirmationEmail({
                    firstName: formData.firstName,
                    lastName: formData.lastName,
                })
            ),
            subject: CONFIRMATION_SUBJECT,
            from: config.from,
            to: formData.email,
        });

        if (!confirmationResult.success) {
            // Pas de détail : la réponse SMTP contient souvent l'adresse du visiteur.
            // Le bureau a reçu la demande, c'est l'essentiel.
            console.error("[contact] Mail de confirmation non envoyé.");
            logDebug('Erreur du mail de confirmation', {
                error: confirmationResult.error,
            });
        }

        return { status: 'success' };
    } catch (error) {
        console.error("[contact] Erreur inattendue pendant l'envoi :", error);
        return { status: 'error' };
    }
};
