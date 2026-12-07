import nodemailer from 'nodemailer';
import type {
    Attachment as NodemailerAttachment,
    SendMailOptions,
} from 'nodemailer';
import path from 'path';
import { readFileSync } from 'fs';
import { EMAIL_LOGO_CID } from '@/emails/email-constants';
import type { EmailResult } from './email.types';
import { resolveSmtpSettings } from './smtp-settings';

type EmailContent = {
    html: string;
    subject: string;
    from: string;
    to: string;
    replyTo?: string;
    cc?: string;
    attachments?: NodemailerAttachment[];
};

/**
 * Relais SMTP (Resend) si `SMTP_HOST`, `SMTP_USER` et `SMTP_PASSWORD` sont
 * posées, sinon la boîte Gandi `SERVER_MAIL`. Voir `smtp-settings.ts`.
 */
const createNodemailerTransport = () => {
    const { settings, missing } = resolveSmtpSettings(process.env);

    if (missing.length > 0) {
        // Noms des variables seulement, jamais leurs valeurs.
        console.warn(
            `[contact] Relais SMTP incomplet (absente : ${missing.join(', ')}). Envoi par la boîte Gandi.`
        );
    }

    return nodemailer.createTransport(settings);
};

const getLogoAttachment = (): NodemailerAttachment | null => {
    try {
        const logoPath = path.join(process.cwd(), 'public', 'images', 'logo', 'logo-jkd-sd-31.png');
        const logoBuffer = readFileSync(logoPath);
        
        return {
            filename: 'logo-jkd-sd-31.png',
            content: logoBuffer,
            cid: EMAIL_LOGO_CID,
        };
    } catch (error) {
        console.error('Erreur lors du chargement du logo:', error);
        return null;
    }
};

export const sendEmailWithNodemailer = async (
    content: EmailContent
): Promise<EmailResult> => {
    try {
        const transporter = createNodemailerTransport();
        
        const mailOptions: SendMailOptions = {
            from: content.from,
            to: content.to,
            subject: content.subject,
            html: content.html,
        };

        if (content.replyTo) {
            mailOptions.replyTo = content.replyTo;
        }

        if (content.cc) {
            mailOptions.cc = content.cc;
        }

        // Ajouter les attachments (logo + autres si présents)
        const attachments: NodemailerAttachment[] = [];
        
        // Ajouter le logo si pas déjà présent dans les attachments
        if (!content.attachments || !content.attachments.some(att => att.cid === EMAIL_LOGO_CID)) {
            const logoAttachment = getLogoAttachment();
            if (logoAttachment) {
                attachments.push(logoAttachment);
            }
        }

        // Ajouter les autres attachments si présents
        if (content.attachments) {
            attachments.push(...content.attachments);
        }

        if (attachments.length > 0) {
            mailOptions.attachments = attachments;
        }

        const response = await transporter.sendMail(mailOptions);

        return {
            success: true,
            messageId: response.messageId,
        };
    } catch (error) {
        const errorMessage =
            error instanceof Error ? error.message : 'Unknown error';
        return {
            success: false,
            error: errorMessage,
        };
    }
};
