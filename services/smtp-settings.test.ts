import { describe, expect, it } from 'vitest';
import { resolveSmtpSettings } from './smtp-settings';

const GANDI_ENV = {
    SERVER_MAIL: 'contact@jkd-selfdefense31.fr',
    SERVER_MAIL_PASSWORD: 'mot-de-passe-gandi',
};

const RELAY_ENV = {
    SMTP_HOST: 'smtp.resend.com',
    SMTP_USER: 'resend',
    SMTP_PASSWORD: 're_cle_de_test',
};

describe('resolveSmtpSettings', () => {
    it('garde la boîte Gandi quand aucun relais n’est configuré', () => {
        expect(resolveSmtpSettings(GANDI_ENV)).toEqual({
            settings: {
                host: 'mail.gandi.net',
                port: 465,
                secure: true,
                requireTLS: false,
                auth: { user: 'contact@jkd-selfdefense31.fr', pass: 'mot-de-passe-gandi' },
            },
            missing: [],
        });
    });

    it('passe par le relais quand hôte, identifiant et mot de passe sont fournis', () => {
        expect(resolveSmtpSettings({ ...GANDI_ENV, ...RELAY_ENV })).toEqual({
            settings: {
                host: 'smtp.resend.com',
                port: 465,
                secure: true,
                requireTLS: false,
                auth: { user: 'resend', pass: 're_cle_de_test' },
            },
            missing: [],
        });
    });

    it('n’a pas besoin de la boîte Gandi pour utiliser le relais', () => {
        // La boîte Gandi ne sera pas renouvelée : le relais doit suffire.
        const { settings } = resolveSmtpSettings(RELAY_ENV);
        expect(settings.host).toBe('smtp.resend.com');
    });

    it('impose STARTTLS sur un port autre que 465', () => {
        const { settings } = resolveSmtpSettings({ ...RELAY_ENV, SMTP_PORT: '587' });
        expect(settings).toMatchObject({ port: 587, secure: false, requireTLS: true });
    });

    it('retire les espaces et retours à la ligne collés avec les valeurs', () => {
        const { settings } = resolveSmtpSettings({
            SMTP_HOST: ' smtp.resend.com\n',
            SMTP_USER: 'resend ',
            SMTP_PASSWORD: 're_cle_de_test\n',
            SMTP_PORT: ' 465 ',
        });
        expect(settings).toMatchObject({
            host: 'smtp.resend.com',
            port: 465,
            auth: { user: 'resend', pass: 're_cle_de_test' },
        });
    });

    it('signale un relais incomplet et garde Gandi en attendant', () => {
        // Cas de la bascule : hôte et identifiant posés, clé pas encore ajoutée.
        const result = resolveSmtpSettings({
            ...GANDI_ENV,
            SMTP_HOST: 'smtp.resend.com',
            SMTP_USER: 'resend',
        });
        expect(result.settings.host).toBe('mail.gandi.net');
        expect(result.missing).toEqual(['SMTP_PASSWORD']);
    });

    it('refuse un port qui n’est pas un nombre', () => {
        expect(() => resolveSmtpSettings({ ...RELAY_ENV, SMTP_PORT: 'abc' })).toThrow(
            'SMTP_PORT'
        );
    });

    it('échoue sans exposer de valeur quand rien n’est configuré', () => {
        const run = () =>
            resolveSmtpSettings({ SMTP_HOST: 'smtp.resend.com', SMTP_PASSWORD: 're_secret' });
        expect(run).toThrow(/SERVER_MAIL/);
        expect(run).not.toThrow(/re_secret|smtp\.resend\.com/);
    });
});
